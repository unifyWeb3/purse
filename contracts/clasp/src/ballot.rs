//! Score sheets nobody can read, and a sum anybody can check.
//!
//! This is the self-tallying vote of Hao, Ryan and Zielinski (2010), once per entry. Judge j has a
//! secret x and a public key X = x·G for every entry. A score s is sealed as C = x·Y + s·G, where
//! Y is the sum of the keys of the judges before j minus the sum of those after j. Add up every
//! judge's C and the masks cancel: what is left is the total times G. Nobody holds a key that opens
//! a sheet; it would take all the other judges together.
//!
//! A sealed score can't be looked at, so each one comes with a proof that it is one of 0 to `top`
//! and was sealed with the right key (Cramer, Damgård and Schoenmakers, 1994, made non-interactive
//! by hashing). Not audited.
use soroban_sdk::{
    contracttype,
    crypto::bn254::{Bn254, Bn254Fr as Fr, Bn254G1Affine as Point},
    xdr::ToXdr,
    Address, Bytes, BytesN, Env, IntoVal, Symbol, Val, Vec, U256,
};

const POINT: u32 = 64;
const SCALAR: u32 = 32;

/// A judge's keys for one jury: a point for each entry they may have to score, and a proof that they
/// know the secret behind every one. Without it a judge could pick keys that undo another's mask.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BallotKeys {
    pub keys: Bytes,
    /// R (64 bytes), then z (32 bytes).
    pub proof: BytesN<96>,
}

/// What a sheet belongs to. Every proof is made for one of these and is worth nothing elsewhere.
pub struct Sheet<'a> {
    pub context: BytesN<32>,
    /// Every judge's keys, in the judges' order.
    pub keys: &'a Vec<Bytes>,
    pub judge: u32,
    pub entries: u32,
    pub top: u32,
}

/// Names a thing by hashing it together with this network and this contract.
pub fn name_of<T: IntoVal<Env, Val>>(env: &Env, what: &str, thing: T) -> BytesN<32> {
    let place: (Symbol, BytesN<32>, Address, Val) = (
        Symbol::new(env, what),
        env.ledger().network_id(),
        env.current_contract_address(),
        thing.into_val(env),
    );
    env.crypto().sha256(&place.to_xdr(env)).into()
}

/// Bytes in a sheet: for every entry C, then a and b for every score, then c and r for every score.
pub fn sheet_len(entries: u32, top: u32) -> u32 {
    entries * (POINT + (top + 1) * (2 * POINT + 2 * SCALAR))
}

/// The sealed scores alone, which is all that is kept of a sheet.
pub fn seals(env: &Env, sheet: &Bytes, entries: u32, top: u32) -> Bytes {
    let each = sheet_len(1, top);
    let mut out = Bytes::new(env);
    for e in 0..entries {
        out.append(&sheet.slice(e * each..e * each + POINT));
    }
    out
}

/// One proof for all of a judge's keys (Schnorr's, batched as by Gennaro and others in 2004):
/// zG = R + t·X1 + t²·X2 + ... holds only for somebody who knows every secret, because t comes from
/// the keys themselves and can't be known while they are being picked.
pub fn know_their_keys(env: &Env, passkey: &BytesN<65>, ballot: &BallotKeys) -> bool {
    let proof: Bytes = ballot.proof.clone().into();
    let commitment = proof.slice(0..POINT);
    let t = challenge(
        env,
        &name_of(
            env,
            "purse_ballot_keys_v1",
            (passkey.clone(), ballot.keys.clone(), commitment.clone()),
        ),
    );
    let mut sum = Sum::new(env);
    let mut power = sum.one();
    sum.add_g(&scalar(&proof, POINT));
    let minus = sum.negative(&power);
    sum.add(&commitment, 0, minus);
    for e in 0..ballot.keys.len() / POINT {
        power = sum.curve.fr_mul(&power, &t);
        let minus = sum.negative(&power);
        sum.add(&ballot.keys, e * POINT, minus);
    }
    sum.cancels()
}

impl Sheet<'_> {
    /// Is every score in this sheet one of 0 to `top`, sealed with this judge's keys?
    pub fn is_right(&self, env: &Env, sheet: &Bytes) -> bool {
        let options = self.top + 1;
        let each = sheet_len(1, self.top);
        if sheet.len() != sheet_len(self.entries, self.top) {
            return false;
        }
        // All equations are checked in one sum, each with its own weight. The weights come from the
        // whole sheet, so they can't be known while it is being made.
        let weights = Weights::new(env, &self.context, sheet);
        let mut sum = Sum::new(env);
        let zero = sum.zero();
        for e in 0..self.entries {
            let at = e * each;
            let (points, scalars) = (at + POINT, at + POINT + options * 2 * POINT);
            let (mut on_x, mut on_y) = (zero.clone(), zero.clone());
            let (mut on_c, mut challenges) = (zero.clone(), zero.clone());
            for k in 0..options {
                let c = scalar(sheet, scalars + k * 2 * SCALAR);
                let r = scalar(sheet, scalars + k * 2 * SCALAR + SCALAR);
                let p = weights.get(2 * (e * options + k));
                let q = weights.get(2 * (e * options + k) + 1);
                let f = &sum.curve;
                challenges = f.fr_add(&challenges, &c);
                // p·(rG - a - cX) + q·(rY - b - c(C - kG)) = 0
                let qc = f.fr_mul(&q, &c);
                let on_g = f.fr_add(&f.fr_mul(&p, &r), &f.fr_mul(&qc, &small(env, k)));
                on_x = f.fr_sub(&on_x, &f.fr_mul(&p, &c));
                on_y = f.fr_add(&on_y, &f.fr_mul(&q, &r));
                on_c = f.fr_sub(&on_c, &qc);
                let (minus_p, minus_q) = (sum.negative(&p), sum.negative(&q));
                sum.add_g(&on_g);
                sum.add(sheet, points + k * 2 * POINT, minus_p);
                sum.add(sheet, points + k * 2 * POINT + POINT, minus_q);
            }
            // The judge's own answer fits only if the others were made up, so one of them is real.
            let mut text: Bytes = self.context.clone().into();
            text.extend_from_array(&e.to_be_bytes());
            text.append(&sheet.slice(at..scalars));
            if challenges != challenge(env, &env.crypto().sha256(&text).into()) {
                return false;
            }
            sum.add(sheet, at, on_c);
            sum.add(&self.keys.get(self.judge).expect("judge"), e * POINT, on_x);
            self.add_mask(&mut sum, e, &on_y, |_| true);
        }
        sum.cancels()
    }

    /// The masks this judge shares with the ones who never handed in a sheet, and a proof that they
    /// are the right ones: D = x·S with the x behind X, where S is Y with only the missing judges
    /// in it. For every entry D, A, B (64 bytes each) and z (32 bytes).
    pub fn covers(&self, env: &Env, missing: u32, cover: &Bytes) -> bool {
        let each = 3 * POINT + SCALAR;
        if cover.len() != self.entries * each {
            return false;
        }
        let mut text: Bytes = self.context.clone().into();
        text.extend_from_array(&missing.to_be_bytes());
        for e in 0..self.entries {
            text.append(&cover.slice(e * each..e * each + 3 * POINT));
        }
        let c = challenge(env, &env.crypto().sha256(&text).into());
        let weights = Weights::new(env, &self.context, cover);
        let mut sum = Sum::new(env);
        for e in 0..self.entries {
            let at = e * each;
            let z = scalar(cover, at + 3 * POINT);
            let (p, q) = (weights.get(2 * e), weights.get(2 * e + 1));
            // p·(zG - A - cX) + q·(zS - B - cD) = 0
            let f = &sum.curve;
            let (on_g, on_s) = (f.fr_mul(&p, &z), f.fr_mul(&q, &z));
            let (pc, qc) = (f.fr_mul(&p, &c), f.fr_mul(&q, &c));
            let (on_d, on_x) = (sum.negative(&qc), sum.negative(&pc));
            let (minus_p, minus_q) = (sum.negative(&p), sum.negative(&q));
            sum.add_g(&on_g);
            sum.add(cover, at, on_d);
            sum.add(cover, at + POINT, minus_p);
            sum.add(cover, at + 2 * POINT, minus_q);
            sum.add(&self.keys.get(self.judge).expect("judge"), e * POINT, on_x);
            self.add_mask(&mut sum, e, &on_s, |k| missing & (1 << k) != 0);
        }
        sum.cancels()
    }

    /// `times` × (the keys of the judges before this one, minus those after), for the judges asked for.
    fn add_mask(&self, sum: &mut Sum, entry: u32, times: &Fr, of: impl Fn(u32) -> bool) {
        let minus = sum.negative(times);
        for k in (0..self.keys.len()).filter(|k| *k != self.judge && of(*k)) {
            let s = if k < self.judge { times } else { &minus };
            sum.add(&self.keys.get(k).expect("judge"), entry * POINT, s.clone());
        }
    }
}

/// Only the shared masks of a cover: D for every entry.
pub fn shares(env: &Env, cover: &Bytes, entries: u32) -> Bytes {
    let mut out = Bytes::new(env);
    for e in 0..entries {
        let at = e * (3 * POINT + SCALAR);
        out.append(&cover.slice(at..at + POINT));
    }
    out
}

/// Each entry's total: all sealed scores together, less the masks shared with missing judges. The
/// curve gives total·G; the total is found by counting up from 0, at most `most` steps.
pub fn totals(
    env: &Env,
    sealed: &Vec<Bytes>,
    covers: &Vec<Bytes>,
    entries: u32,
    most: u32,
) -> Vec<u32> {
    let curve = env.crypto().bn254();
    let zero = BytesN::from_array(env, &[0; 64]);
    let mut steps = Vec::new(env);
    let mut at = Point::from_bytes(zero.clone());
    for _ in 0..=most {
        steps.push_back(at.to_bytes());
        at = curve.g1_add(&at, &generator(env));
    }
    let mut out = Vec::new(env);
    for e in 0..entries {
        let mut left = Point::from_bytes(zero.clone());
        let mut right = Point::from_bytes(zero.clone());
        for s in sealed.iter() {
            left = curve.g1_add(&left, &point(&s, e * POINT));
        }
        for d in covers.iter() {
            right = curve.g1_add(&right, &point(&d, e * POINT));
        }
        // left = right + total·G
        let total = steps.iter().position(|step| {
            curve.g1_add(&right, &Point::from_bytes(step)).to_bytes() == left.to_bytes()
        });
        out.push_back(total.expect("the sheets don't add up") as u32);
    }
    out
}

/// A sum of points, each times a number, worked out in one go at the end.
struct Sum {
    env: Env,
    curve: Bn254,
    points: Vec<Point>,
    times: Vec<Fr>,
    on_g: Fr,
}

impl Sum {
    fn new(env: &Env) -> Self {
        Self {
            env: env.clone(),
            curve: env.crypto().bn254(),
            points: Vec::new(env),
            times: Vec::new(env),
            on_g: small(env, 0),
        }
    }
    fn zero(&self) -> Fr {
        small(&self.env, 0)
    }
    fn one(&self) -> Fr {
        small(&self.env, 1)
    }
    fn negative(&self, n: &Fr) -> Fr {
        self.curve.fr_sub(&self.zero(), n)
    }
    fn add(&mut self, bytes: &Bytes, at: u32, times: Fr) {
        self.points.push_back(point(bytes, at));
        self.times.push_back(times);
    }
    fn add_g(&mut self, times: &Fr) {
        self.on_g = self.curve.fr_add(&self.on_g, times);
    }
    fn cancels(mut self) -> bool {
        self.points.push_back(generator(&self.env));
        self.times.push_back(self.on_g.clone());
        let sum = self.curve.g1_msm(self.points, self.times);
        sum.to_bytes() == BytesN::from_array(&self.env, &[0; 64])
    }
}

struct Weights<'a> {
    env: &'a Env,
    seed: BytesN<32>,
}

impl<'a> Weights<'a> {
    fn new(env: &'a Env, context: &BytesN<32>, all: &Bytes) -> Self {
        let mut text: Bytes = context.clone().into();
        text.append(all);
        let seed = env.crypto().sha256(&text).into();
        Self { env, seed }
    }
    /// 128 bits: the chance that a wrong sheet fits is about one in 2^128.
    fn get(&self, i: u32) -> Fr {
        let mut text: Bytes = self.seed.clone().into();
        text.extend_from_array(&i.to_be_bytes());
        let mut h = self.env.crypto().sha256(&text).to_array();
        h[..16].fill(0);
        Fr::from_bytes(BytesN::from_array(self.env, &h))
    }
}

/// 248 bits of a hash, which always is below the order of the curve.
fn challenge(env: &Env, hash: &BytesN<32>) -> Fr {
    let mut h = hash.to_array();
    h[0] = 0;
    Fr::from_bytes(BytesN::from_array(env, &h))
}

fn small(env: &Env, n: u32) -> Fr {
    Fr::from_u256(U256::from_u32(env, n))
}

fn generator(env: &Env) -> Point {
    let mut g = [0; 64];
    (g[31], g[63]) = (1, 2);
    Point::from_bytes(BytesN::from_array(env, &g))
}

fn point(bytes: &Bytes, at: u32) -> Point {
    Point::from_bytes(bytes.slice(at..at + POINT).try_into().expect("a point"))
}

fn scalar(bytes: &Bytes, at: u32) -> Fr {
    Fr::from_bytes(bytes.slice(at..at + SCALAR).try_into().expect("a number"))
}
