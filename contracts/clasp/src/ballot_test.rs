//! The sealed judging, against the real Purse contract. The judges' side is written out here a second
//! time, on purpose apart from the browser's. The deployed contract is asked about the browser's
//! sheets by `npm run jury-demo` and `npm run smoke`.
use super::ballot::{sheet_len, BallotKeys};
use super::test::{next_rand, Passkey, World, DAY, NOW, XLM};
use super::*;
use soroban_sdk::{
    crypto::bn254::{Bn254Fr as Fr, Bn254G1Affine as Point},
    testutils::Address as _,
    U256,
};
use std::vec::Vec as List;

struct Maths<'a>(&'a Env);
impl Maths<'_> {
    fn n(&self, n: u32) -> Fr {
        Fr::from_u256(U256::from_u32(self.0, n))
    }
    fn g(&self) -> Point {
        let mut g = [0; 64];
        (g[31], g[63]) = (1, 2);
        Point::from_bytes(BytesN::from_array(self.0, &g))
    }
    fn zero(&self) -> Point {
        Point::from_bytes(BytesN::from_array(self.0, &[0; 64]))
    }
    fn mul(&self, p: &Point, n: &Fr) -> Point {
        self.0.crypto().bn254().g1_mul(p, n)
    }
    fn plus(&self, p: &Point, q: &Point) -> Point {
        self.0.crypto().bn254().g1_add(p, q)
    }
    fn minus(&self, p: &Point, q: &Point) -> Point {
        let one_less = self.0.crypto().bn254().fr_sub(&self.n(0), &self.n(1));
        self.plus(p, &self.mul(q, &one_less))
    }
    fn hash(&self, hash: BytesN<32>) -> Fr {
        let mut h = hash.to_array();
        h[0] = 0;
        Fr::from_bytes(BytesN::from_array(self.0, &h))
    }
}

/// A judge's secrets for one jury.
struct Voter {
    x: List<Fr>,
    keys: Bytes,
    seed: u64,
}

struct Room {
    w: World,
    id: u64,
    voters: List<Voter>,
    passkeys: List<Passkey>,
    entries: List<Address>,
    top: u32,
}

impl Voter {
    fn new(env: &Env, seed: u64, entries: u32) -> Self {
        let m = Maths(env);
        let mut v = Self {
            x: List::new(),
            keys: Bytes::new(env),
            seed: seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1,
        };
        for _ in 0..entries {
            let x = v.random(env);
            v.keys.append(&m.mul(&m.g(), &x).to_bytes().into());
            v.x.push(x);
        }
        v
    }
    fn random(&mut self, env: &Env) -> Fr {
        let mut b = [0; 32];
        for part in b.chunks_mut(8) {
            self.seed = next_rand(self.seed);
            part.copy_from_slice(&self.seed.to_be_bytes());
        }
        // Reduced by the host, so it can be any number below the order.
        Fr::from_bytes(BytesN::from_array(env, &b))
    }
    fn key(&self, e: u32) -> Point {
        Point::from_bytes(self.keys.slice(e * 64..e * 64 + 64).try_into().unwrap())
    }
    fn ballot(&mut self, w: &World, passkey: &BytesN<65>) -> BallotKeys {
        let (env, w_) = (&w.env, self.random(&w.env));
        let (m, f) = (Maths(env), env.crypto().bn254());
        let r: Bytes = m.mul(&m.g(), &w_).to_bytes().into();
        let t = m.hash(env.as_contract(&w.clasp.address, || {
            ballot::name_of(
                env,
                "purse_ballot_keys_v1",
                (passkey.clone(), self.keys.clone(), r.clone()),
            )
        }));
        let (mut z, mut power) = (w_, m.n(1));
        for x in &self.x {
            power = f.fr_mul(&power, &t);
            z = f.fr_add(&z, &f.fr_mul(&power, x));
        }
        let mut proof = r;
        proof.append(&z.to_bytes().into());
        BallotKeys {
            keys: self.keys.clone(),
            proof: proof.try_into().unwrap(),
        }
    }
}

impl Room {
    fn names(w: &World, n: usize) -> (List<Passkey>, Vec<Judge>) {
        let passkeys: List<_> = (0..n).map(|i| Passkey::new(i as u8 + 1)).collect();
        let mut judges = Vec::new(&w.env);
        for (i, p) in passkeys.iter().enumerate() {
            judges.push_back(Judge {
                name: w.text(&std::format!("Judge {i}")),
                key: p.public(&w.env),
            });
        }
        (passkeys, judges)
    }
    fn jury(
        w: &World,
        voters: &mut [Voter],
        judges: &Vec<Judge>,
        entries: &[Address],
        prizes: &[i128],
        top: u32,
    ) -> Jury {
        let mut list = Vec::new(&w.env);
        for (i, a) in entries.iter().enumerate() {
            list.push_back(Entrant {
                label: w.text(&std::format!("Team {i}")),
                destination: EntryDestination::Wallet(a.clone()),
            });
        }
        let mut ballots = Vec::new(&w.env);
        for (v, j) in voters.iter_mut().zip(judges.iter()) {
            ballots.push_back(v.ballot(w, &j.key));
        }
        Jury {
            entries: list,
            prizes: Vec::from_slice(&w.env, prizes),
            top,
            ballots,
        }
    }
    /// $0.10 for 1 XLM, a week to judge, a tenth more XLM than needed.
    fn new(judges: usize, entries: usize, prizes: &[i128], needed: u32, top: u32) -> Self {
        let w = World::new();
        w.env.cost_estimate().budget().reset_unlimited();
        let (passkeys, list) = Self::names(&w, judges);
        let mut voters: List<_> = (0..judges)
            .map(|i| Voter::new(&w.env, i as u64 + 7, entries as u32))
            .collect();
        let entries: List<_> = (0..entries).map(|_| Address::generate(&w.env)).collect();
        let jury = Self::jury(&w, &mut voters, &list, &entries, prizes, top);
        let xlm = prizes.iter().sum::<i128>() * XLM / 10 * 11 / 10;
        let id = w.clasp.lock_sealed(
            &w.sponsor,
            &w.text("Finals"),
            &list,
            &needed,
            &(NOW + 7 * DAY),
            &xlm,
            &jury,
        );
        w.strict();
        Self {
            w,
            id,
            voters,
            passkeys,
            entries,
            top,
        }
    }
    fn mask(&self, j: usize, e: u32, of: impl Fn(usize) -> bool) -> Point {
        let m = Maths(&self.w.env);
        let mut y = m.zero();
        for (k, v) in self
            .voters
            .iter()
            .enumerate()
            .filter(|(k, _)| *k != j && of(*k))
        {
            y = if k < j {
                m.plus(&y, &v.key(e))
            } else {
                m.minus(&y, &v.key(e))
            };
        }
        y
    }
    fn context(&self, what: &str, j: usize) -> BytesN<32> {
        let b = self.w.clasp.get_ballot(&self.id).unwrap();
        self.w.env.as_contract(&self.w.clasp.address, || {
            ballot::name_of(
                &self.w.env,
                what,
                (
                    self.id,
                    j as u32,
                    b.entries.len(),
                    b.top,
                    b.keys_hash.clone(),
                ),
            )
        })
    }
    /// `real` is the score inside the seal, `said` the one the proof is about. An honest judge has one.
    /// With `said` empty every answer is made up, so that each equation holds for any score at all,
    /// and only the hash can tell.
    fn sheet_with(&mut self, j: usize, real: &[u32], said: &[u32]) -> Bytes {
        let env = self.w.env.clone();
        let (m, f) = (Maths(&env), env.crypto().bn254());
        let context = self.context("purse_sheet_v1", j);
        let mut out = Bytes::new(&env);
        for e in 0..real.len() {
            let (x, y) = (
                self.voters[j].x[e].clone(),
                self.mask(j, e as u32, |_| true),
            );
            let sealed = m.plus(&m.mul(&y, &x), &m.mul(&m.g(), &m.n(real[e])));
            let mut points: Bytes = sealed.to_bytes().into();
            let mut numbers: List<(Fr, Fr)> = List::new();
            for k in 0..=self.top {
                let (t, c) = (self.voters[j].random(&env), self.voters[j].random(&env));
                let off = f.fr_mul(
                    &c,
                    &f.fr_sub(&m.n(k), &m.n(*said.get(e).unwrap_or(&real[e]))),
                );
                points.append(&m.mul(&m.g(), &t).to_bytes().into());
                points.append(
                    &m.plus(&m.mul(&y, &t), &m.mul(&m.g(), &off))
                        .to_bytes()
                        .into(),
                );
                numbers.push((c, t));
            }
            let mut text: Bytes = context.clone().into();
            text.extend_from_array(&(e as u32).to_be_bytes());
            text.append(&points);
            if let Some(said) = said.get(e) {
                let mut own = m.hash(env.crypto().sha256(&text).into());
                for (k, (c, _)) in numbers.iter().enumerate() {
                    if k as u32 != *said {
                        own = f.fr_sub(&own, c);
                    }
                }
                numbers[*said as usize].0 = own;
            }
            out.append(&points);
            for (c, t) in numbers {
                out.append(&c.to_bytes().into());
                out.append(&f.fr_add(&t, &f.fr_mul(&c, &x)).to_bytes().into());
            }
        }
        out
    }
    fn sheet(&mut self, j: usize, scores: &[u32]) -> Bytes {
        self.sheet_with(j, scores, scores)
    }
    fn try_cast(&self, j: usize, sheet: &Bytes, hand: usize) -> bool {
        let hash = self.w.env.crypto().sha256(sheet).into();
        let c = self.w.clasp.sheet_challenge(&self.id, &(j as u32), &hash);
        let a = self.passkeys[hand].approve(&self.w.env, &c);
        self.w
            .clasp
            .try_cast(&self.id, &(j as u32), sheet, &a)
            .is_ok()
    }
    fn cast(&mut self, j: usize, scores: &[u32]) {
        let sheet = self.sheet(j, scores);
        assert!(self.try_cast(j, &sheet, j), "judge {j}");
    }
    fn cover(&mut self, j: usize, missing: &[usize]) -> Bytes {
        let env = self.w.env.clone();
        let (m, f) = (Maths(&env), env.crypto().bn254());
        let (mut text, mut made): (Bytes, List<(Bytes, Fr)>) =
            (self.context("purse_cover_v1", j).into(), List::new());
        text.extend_from_array(&missing.iter().fold(0u32, |b, k| b | 1 << k).to_be_bytes());
        for e in 0..self.entries.len() {
            let s = self.mask(j, e as u32, |k| missing.contains(&k));
            let w = self.voters[j].random(&env);
            let mut points: Bytes = m.mul(&s, &self.voters[j].x[e]).to_bytes().into();
            points.append(&m.mul(&m.g(), &w).to_bytes().into());
            points.append(&m.mul(&s, &w).to_bytes().into());
            text.append(&points);
            made.push((points, w));
        }
        let c = m.hash(env.crypto().sha256(&text).into());
        let mut out = Bytes::new(&env);
        for (e, (points, w)) in made.into_iter().enumerate() {
            out.append(&points);
            out.append(
                &f.fr_add(&w, &f.fr_mul(&c, &self.voters[j].x[e]))
                    .to_bytes()
                    .into(),
            );
        }
        out
    }
    fn got(&self) -> List<i128> {
        self.entries
            .iter()
            .map(|a| self.w.xlm.balance(a) / (XLM / 10))
            .collect()
    }
    fn totals(&self) -> List<u32> {
        self.w.clasp.totals(&self.id).iter().collect()
    }
}

#[test]
fn the_highest_totals_are_paid_and_no_sheet_is_opened() {
    let mut r = Room::new(3, 4, &[5_000, 3_000, 2_000], 2, 10);
    r.cast(1, &[7, 0, 10, 3]);
    r.cast(0, &[9, 1, 8, 4]);
    assert!(r.w.clasp.try_count(&r.id).is_err(), "one sheet is missing");
    r.cast(2, &[8, 10, 9, 0]);
    assert_eq!(r.totals(), [24, 11, 27, 7]);
    assert_eq!(r.w.clasp.count(&r.id), Opened::Paid(1));
    // In cents: the third entry first, then the first, then the second.
    assert_eq!(r.got(), [3_000, 2_000, 5_000, 0]);
    assert!(r.w.clasp.try_count(&r.id).is_err(), "paid once");
    assert_eq!(r.w.clasp.give_back(&r.id), 100 * XLM);
    assert_eq!(r.w.held(), 0);
    // What is on the chain says nothing about a sheet: the same scores sealed by two judges differ.
    let kept = r.w.clasp.get_sheet(&r.id, &1).unwrap();
    assert_eq!(kept.len(), 4 * 64);
}

#[test]
fn a_judge_cant_give_more_than_the_highest_score() {
    let mut r = Room::new(3, 2, &[10_000], 2, 10);
    // Eleven in the seal, and a proof that claims ten, or claims eleven with one option too many.
    let sheet = r.sheet_with(0, &[11, 0], &[10, 0]);
    assert!(!r.w.clasp.check_sheet(&r.id, &0, &sheet));
    assert!(!r.try_cast(0, &sheet, 0));
    r.top = 11;
    let sheet = r.sheet(0, &[11, 0]);
    r.top = 10;
    assert!(!r.w.clasp.check_sheet(&r.id, &0, &sheet));
    // The best forgery there is: every equation holds, for a million points as well as for one.
    for forged in [[1_000_000, 0], [3, 4]] {
        let sheet = r.sheet_with(0, &forged, &[]);
        assert!(!r.w.clasp.check_sheet(&r.id, &0, &sheet));
        assert!(!r.try_cast(0, &sheet, 0));
    }
    // A secret that isn't the one behind the judge's key: the masks wouldn't cancel, and nobody
    // could ever count.
    let own = r.voters[0].x.clone();
    r.voters[0].x[1] = own[0].clone();
    let sheet = r.sheet(0, &[10, 0]);
    assert!(!r.try_cast(0, &sheet, 0));
    r.voters[0].x = own;
    r.cast(0, &[10, 0]);
}

#[test]
fn a_sheet_fits_one_judge_in_one_lock_and_not_one_byte_less() {
    let mut r = Room::new(3, 2, &[10_000], 2, 5);
    let sheet = r.sheet(0, &[5, 2]);
    assert!(r.w.clasp.check_sheet(&r.id, &0, &sheet));
    assert!(!r.w.clasp.check_sheet(&r.id, &1, &sheet), "another judge");
    assert!(!r.try_cast(0, &sheet, 1), "another judge's passkey");
    // Every part of it: seal, a, b, c and r of the first entry, and the last byte of all.
    for at in [
        63,
        64 + 63,
        128 + 63,
        64 + 6 * 128 + 31,
        64 + 6 * 128 + 63,
        sheet.len() - 1,
    ] {
        let mut bad = sheet.clone();
        bad.set(at, bad.get(at).unwrap() ^ 1);
        assert!(
            r.w.clasp.try_check_sheet(&r.id, &0, &bad) != Ok(Ok(true)),
            "byte {at}"
        );
        assert!(!r.try_cast(0, &bad, 0), "byte {at}");
    }
    for len in [0, 64, sheet.len() - 64] {
        assert!(!r.try_cast(0, &sheet.slice(0..len), 0));
    }
    assert!(r.try_cast(0, &sheet, 0));
    assert!(!r.try_cast(0, &sheet, 0), "twice");
    let again = r.sheet(0, &[0, 0]);
    assert!(!r.try_cast(0, &again, 0), "a second thought");
    r.w.later(7 * DAY + 1);
    let late = r.sheet(1, &[1, 1]);
    assert!(!r.try_cast(1, &late, 1), "too late");
}

// DeepSeek's review, 29 December: with three judges, the third registers the first one's keys. The
// second judge's mask is then zero, and their scores are there to read.
#[test]
fn keys_are_only_taken_from_someone_who_knows_the_secret_behind_every_one() {
    let w = World::new();
    w.env.cost_estimate().budget().reset_unlimited();
    let (_, judges) = Room::names(&w, 3);
    let entries = [Address::generate(&w.env), Address::generate(&w.env)];
    let mut voters: List<_> = (0..3).map(|i| Voter::new(&w.env, i + 1, 2)).collect();
    let lock = |jury: &Jury| {
        w.clasp
            .try_lock_sealed(
                &w.sponsor,
                &w.text("Finals"),
                &judges,
                &2,
                &(NOW + DAY),
                &(1_100 * XLM),
                jury,
            )
            .is_ok()
    };
    let good = Room::jury(&w, &mut voters, &judges, &entries, &[10_000], 10);
    let first = good.ballots.get(0).unwrap();

    let mut copied = good.clone();
    copied.ballots.set(2, first.clone());
    assert!(!lock(&copied), "the first judge's keys and proof");

    // One stolen key among their own, with a proof made as well as it can be.
    let mut keys = first.keys.slice(0..64);
    keys.append(&voters[2].keys.slice(64..128));
    let own = core::mem::replace(&mut voters[2].keys, keys);
    let mut mixed = good.clone();
    mixed
        .ballots
        .set(2, voters[2].ballot(&w, &judges.get(2).unwrap().key));
    assert!(!lock(&mixed));
    voters[2].keys = own;

    // Somebody else's keys under one's own passkey.
    let mut moved = good.clone();
    moved.ballots.set(1, good.ballots.get(2).unwrap());
    assert!(!lock(&moved));
    assert!(lock(&good));
}

#[test]
fn ballot_keys_seal_one_sheet_in_their_life() {
    let mut r = Room::new(3, 2, &[10_000], 2, 10);
    r.w.env.mock_all_auths();
    let (_, judges) = Room::names(&r.w, 3);
    let entries = r.entries.clone();
    let jury = Room::jury(&r.w, &mut r.voters, &judges, &entries, &[10_000], 10);
    let again = |r: &Room| {
        r.w.clasp.try_lock_sealed(
            &r.w.sponsor,
            &r.w.text("Finals"),
            &judges,
            &2,
            &(NOW + 7 * DAY),
            &(1_100 * XLM),
            &jury,
        )
    };
    let other = again(&r).unwrap().unwrap(); // not used yet, so another lock may name them
    r.cast(0, &[3, 4]);
    assert!(again(&r).is_err(), "a lock with keys that were used");
    let first = core::mem::replace(&mut r.id, other);
    let sheet = r.sheet(0, &[9, 4]);
    assert!(
        r.w.clasp.check_sheet(&r.id, &0, &sheet),
        "nothing wrong with the sheet"
    );
    assert!(!r.try_cast(0, &sheet, 0), "but it would give 9 - 3 away");
    r.id = first;
}

#[test]
fn a_judge_who_stays_away_doesnt_count() {
    let mut r = Room::new(5, 3, &[6_000, 4_000], 3, 10);
    r.cast(0, &[1, 9, 3]);
    r.cast(4, &[2, 8, 3]);
    r.cast(2, &[3, 7, 4]);
    let early = r.cover(0, &[1, 3]);
    assert!(
        r.w.clasp.try_cover(&r.id, &0, &early).is_err(),
        "they still have time"
    );
    r.w.later(7 * DAY + 1);
    r.w.price(10_000_000_000_000);
    assert!(r.w.clasp.try_count(&r.id).is_err());
    let wrong = r.cover(0, &[1]);
    assert!(
        r.w.clasp.try_cover(&r.id, &0, &wrong).is_err(),
        "covers for one of the two"
    );
    let mut bent = r.cover(0, &[1, 3]);
    bent.set(230, bent.get(230).unwrap() ^ 1);
    assert!(r.w.clasp.try_cover(&r.id, &0, &bent).is_err());
    let theirs = r.cover(2, &[1, 3]);
    assert!(
        r.w.clasp.try_cover(&r.id, &0, &theirs).is_err(),
        "another judge's"
    );
    for j in [2, 0] {
        let c = r.cover(j, &[1, 3]);
        r.w.clasp.cover(&r.id, &(j as u32), &c);
    }
    assert!(
        r.w.clasp.try_count(&r.id).is_err(),
        "one of the three hasn't"
    );
    let last = r.cover(4, &[1, 3]);
    r.w.clasp.cover(&r.id, &4, &last);
    assert!(r.w.clasp.try_cover(&r.id, &4, &last).is_err(), "twice");
    let away = r.cover(1, &[3]);
    assert!(
        r.w.clasp.try_cover(&r.id, &1, &away).is_err(),
        "never scored"
    );
    assert_eq!(r.totals(), [6, 24, 10]);
    assert!(
        r.w.clasp.try_give_back(&r.id).is_err(),
        "the winners have a week"
    );
    r.w.clasp.count(&r.id);
    assert_eq!(r.got(), [0, 6_000, 4_000]);
}

// Found while reviewing the rules, 29 December: a sponsor has two judges in their pocket. One never
// scores. The other scores, sees that the wrong team would win, and never covers for the first. The
// count would hang until the week is over and the money is back with the sponsor.
#[test]
fn two_judges_together_cant_send_the_money_back() {
    let mut r = Room::new(5, 2, &[10_000], 2, 10);
    (1..5).for_each(|j| r.cast(j, &[j as u32, 0]));
    r.w.later(7 * DAY + 1);
    for j in [1, 2] {
        let c = r.cover(j, &[0]);
        r.w.clasp.cover(&r.id, &(j as u32), &c);
    }
    r.w.later(2 * DAY - 1);
    assert!(
        r.w.clasp.try_leave_out(&r.id).is_err(),
        "they still have time"
    );
    let honest = r.cover(3, &[0]);
    r.w.clasp.cover(&r.id, &3, &honest);
    r.w.later(1);
    r.w.clasp.leave_out(&r.id);
    let b = r.w.clasp.get_ballot(&r.id).unwrap();
    assert_eq!((b.cast, b.covered, b.left_out), (0b01110, 0, 0b10000));
    // What was covered before fits the old set only, and the one left out has no say any more.
    assert!(r.w.clasp.try_cover(&r.id, &3, &honest).is_err());
    let out = r.cover(4, &[0]);
    assert!(r.w.clasp.try_cover(&r.id, &4, &out).is_err());
    assert!(r.w.clasp.try_count(&r.id).is_err());
    for j in [1, 2, 3] {
        let c = r.cover(j, &[0, 4]);
        r.w.clasp.cover(&r.id, &(j as u32), &c);
    }
    assert_eq!(r.totals(), [6, 0]);
    // The week starts again, so the time this took isn't the winners' loss.
    r.w.later(6 * DAY);
    assert!(r.w.clasp.try_give_back(&r.id).is_err());
    r.w.price(10_000_000_000_000);
    r.w.clasp.count(&r.id);
    assert_eq!(r.got(), [10_000, 0]);
}

#[test]
fn nobody_is_left_out_without_a_reason() {
    // Everyone scored: nobody has to cover, and nobody can be left out.
    let mut full = Room::new(3, 2, &[10_000], 2, 10);
    (0..3).for_each(|j| full.cast(j, &[1, 2]));
    full.w.later(10 * DAY);
    assert!(full.w.clasp.try_leave_out(&full.id).is_err());
    // Everyone who scored has covered.
    let mut done = Room::new(3, 2, &[10_000], 2, 10);
    (0..2).for_each(|j| done.cast(j, &[1, 2]));
    done.w.later(10 * DAY);
    for j in 0..2 {
        let c = done.cover(j, &[2]);
        done.w.clasp.cover(&done.id, &(j as u32), &c);
    }
    assert!(done.w.clasp.try_leave_out(&done.id).is_err());
    // Too few would be left: then the money goes back after the week, as before.
    let mut few = Room::new(3, 2, &[10_000], 2, 10);
    (0..2).for_each(|j| few.cast(j, &[1, 2]));
    few.w.later(10 * DAY);
    let c = few.cover(0, &[2]);
    few.w.clasp.cover(&few.id, &0, &c);
    assert!(few.w.clasp.try_leave_out(&few.id).is_err());
    few.w.later(4 * DAY + 1);
    assert_eq!(few.w.clasp.give_back(&few.id), 1_100 * XLM);
}

#[test]
fn the_money_always_finds_a_way_out() {
    // Too few sheets by the deadline: nothing can be counted, so it goes back at once.
    let mut few = Room::new(4, 2, &[10_000], 3, 10);
    few.cast(0, &[1, 2]);
    few.cast(1, &[1, 2]);
    assert!(few.w.clasp.try_give_back(&few.id).is_err());
    few.w.later(7 * DAY + 1);
    assert_eq!(few.w.clasp.give_back(&few.id), 1_100 * XLM);
    assert!(few.w.clasp.try_count(&few.id).is_err());

    // Enough sheets, but the others never cover for the missing judge: a week later.
    let mut stuck = Room::new(4, 2, &[10_000], 3, 10);
    (0..3).for_each(|j| stuck.cast(j, &[1, 2]));
    stuck.w.later(14 * DAY);
    assert!(stuck.w.clasp.try_give_back(&stuck.id).is_err());
    stuck.w.later(1);
    assert_eq!(stuck.w.clasp.give_back(&stuck.id), 1_100 * XLM);
}

#[test]
fn a_bad_price_pays_nobody_and_the_sheets_still_count() {
    let mut r = Room::new(3, 2, &[7_000, 3_000], 2, 10);
    (0..3).for_each(|j| r.cast(j, &[j as u32, 5]));
    r.w.later(3 * DAY);
    assert_eq!(r.w.clasp.count(&r.id), Opened::Refused(1));
    assert_eq!((r.got(), r.w.held()), (std::vec![0, 0], 1_100 * XLM));
    r.w.price(10_000_000_000_000);
    assert_eq!(r.w.clasp.count(&r.id), Opened::Paid(2));
    assert_eq!(r.got(), [3_000, 7_000]);
}

// The promise is paid in full or not at all, so a lock can run out of time with every score in it.
#[test]
fn a_lock_that_is_short_waits_a_week_for_more_xlm_and_no_longer() {
    let short = || {
        let mut r = Room::new(3, 2, &[10_000], 2, 10);
        (0..3).for_each(|j| r.cast(j, &[j as u32, 5]));
        r.w.later(7 * DAY);
        r.w.price(8_000_000_000_000); // $100 is 1,250 XLM now, and 1,100 are there
        assert!(r.w.clasp.try_count(&r.id).is_err());
        assert!(r.w.clasp.try_give_back(&r.id).is_err());
        r
    };
    let r = short();
    r.w.clasp
        .mock_all_auths()
        .add(&r.w.sponsor, &r.id, &(150 * XLM));
    assert_eq!(r.w.clasp.count(&r.id), Opened::Paid(1));
    // `got` counts at $0.10: these are the 1,250 XLM.
    assert_eq!((r.got(), r.w.held()), (std::vec![0, 12_500], 0));

    let r = short();
    r.w.later(7 * DAY);
    assert!(r.w.clasp.try_give_back(&r.id).is_err());
    r.w.later(1);
    assert_eq!(r.w.clasp.give_back(&r.id), 1_100 * XLM);
    r.w.price(10_000_000_000_000);
    assert!(r.w.clasp.try_count(&r.id).is_err(), "too late");
}

#[test]
fn equal_totals_share_the_prizes_of_their_places_to_the_cent() {
    // First alone; three share second and third (3,000 + 2,000); the fifth gets nothing.
    let mut r = Room::new(3, 5, &[5_000, 3_000, 2_000], 2, 10);
    (0..3).for_each(|j| r.cast(j, &[4, 9, 4, 4, 1]));
    r.w.clasp.count(&r.id);
    assert_eq!(r.got(), [1_667, 5_000, 1_667, 1_666, 0]);
    // Everyone the same, nothing for anyone: they share it all.
    let mut r = Room::new(3, 3, &[10_000], 2, 10);
    (0..3).for_each(|j| r.cast(j, &[0, 0, 0]));
    r.w.clasp.count(&r.id);
    assert_eq!(r.got(), [3_334, 3_333, 3_333]);
}

#[test]
fn nobody_can_sign_a_list_over_the_scores() {
    let r = Room::new(3, 2, &[10_000], 2, 10);
    let list = vec![
        &r.w.env,
        NewEntry {
            label: r.w.text("Friend"),
            usd_cents: 10_000,
            destination: EntryDestination::Wallet(r.entries[1].clone()),
            deadline: 0,
        },
    ];
    let hash = r.w.clasp.list_hash(&r.id, &list);
    for j in 0..2 {
        let c = r.w.clasp.challenge(&r.id, &j, &hash, &1);
        let a = r.passkeys[j as usize].approve(&r.w.env, &c);
        assert!(r.w.clasp.try_sign(&r.id, &j, &hash, &1, &a).is_err());
    }
    assert!(r.w.clasp.try_open(&r.id, &list).is_err());
    // And a lock whose judges sign a list has no scores.
    r.w.env.mock_all_auths();
    let plain = r.w.lock();
    assert!(r.w.clasp.try_count(&plain).is_err() && r.w.clasp.get_ballot(&plain).is_none());
}

#[test]
fn a_jury_with_a_hole_in_its_rules_isnt_locked() {
    let w = World::new();
    w.env.cost_estimate().budget().reset_unlimited();
    let (_, judges) = Room::names(&w, 3);
    let entries = [Address::generate(&w.env), Address::generate(&w.env)];
    let mut voters: List<_> = (0..3).map(|i| Voter::new(&w.env, i + 1, 2)).collect();
    let good = Room::jury(&w, &mut voters, &judges, &entries, &[6_000, 4_000], 10);
    let lock = |judges: &Vec<Judge>, needed: u32, jury: &Jury| {
        w.clasp
            .try_lock_sealed(
                &w.sponsor,
                &w.text("Finals"),
                judges,
                &needed,
                &(NOW + DAY),
                &(1_100 * XLM),
                jury,
            )
            .is_ok()
    };
    let with = |change: &dyn Fn(&mut Jury)| {
        let mut j = good.clone();
        change(&mut j);
        lock(&judges, 2, &j)
    };
    assert!(
        !with(&|j| j.prizes = vec![&w.env, 4_000, 6_000]),
        "more for the second"
    );
    assert!(
        !with(&|j| j.prizes = vec![&w.env, 6_000, 3_999, 1]),
        "more prizes than entries"
    );
    assert!(!with(&|j| j.prizes = Vec::new(&w.env)));
    assert!(
        !with(&|j| j.prizes = vec![&w.env, 9_999, 1]),
        "a cent to share"
    );
    assert!(!with(&|j| j.top = 0) && !with(&|j| j.top = 11));
    assert!(
        !with(&|j| j.entries.set(1, j.entries.get(0).unwrap())),
        "same address"
    );
    assert!(!with(&|j| {
        let mut e = j.entries.get(0).unwrap();
        e.destination = EntryDestination::Claim(BytesN::from_array(&w.env, &[1; 32]));
        j.entries.set(0, e);
    }));
    assert!(!with(&|j| {
        j.ballots.pop_back();
    }));
    let third = Entrant {
        label: w.text("Late"),
        destination: EntryDestination::Wallet(Address::generate(&w.env)),
    };
    assert!(
        !with(&|j| j.entries.push_back(third.clone())),
        "an entry without keys"
    );
    assert!(
        !lock(&judges, 1, &good),
        "a single sheet would be read from its total"
    );
    assert!(!lock(&judges, 4, &good));
    let mut two = judges.clone();
    two.pop_back();
    let mut pair = good.clone();
    pair.ballots.pop_back();
    assert!(!lock(&two, 2, &pair), "two judges know each other's");
    assert!(lock(&judges, 2, &good));
}

/// The sums are right for any jury, and every cent of the promise is paid.
#[test]
fn any_scores_add_up_and_pay_the_whole_promise() {
    let mut seed = 0x5EED_u64;
    let mut roll = |sides: u32| {
        seed = next_rand(seed);
        (seed % sides as u64) as u32
    };
    for (judges, entries, top) in [(3, 1, 10), (3, 6, 2), (4, 5, 7), (7, 3, 10)] {
        let prizes: List<i128> = [5_000, 3_001, 1_999][..entries.min(3)].into();
        let mut r = Room::new(judges, entries, &prizes, 2, top);
        let mut sums = std::vec![0; entries];
        for j in 0..judges {
            let scores: List<u32> = (0..entries).map(|_| roll(top + 1)).collect();
            sums.iter_mut().zip(&scores).for_each(|(a, b)| *a += b);
            r.cast(j, &scores);
        }
        assert_eq!(r.totals(), sums);
        r.w.clasp.count(&r.id);
        assert_eq!(r.got().iter().sum::<i128>(), prizes.iter().sum::<i128>());
        let paid = r.got();
        for (a, x) in sums.iter().zip(&paid) {
            for (b, y) in sums.iter().zip(&paid) {
                assert!(a <= b || x >= y, "a higher total never gets less");
                assert!(
                    a != b || (x - y).abs() <= 1,
                    "equals differ by a cent at most"
                );
            }
        }
    }
}

/// The largest jury there can be, against the network's limits of 400 million instructions,
/// 40 MB of memory and 132 KB a transaction. The contract's own code comes on top of this.
#[test]
fn the_largest_jury_fits() {
    let mut r = Room::new(9, 16, &[2_000; 5], 5, 10);
    let sheet = r.sheet(4, &[10; 16]);
    assert_eq!(sheet.len(), sheet_len(16, 10));
    let hash = r.w.env.crypto().sha256(&sheet).into();
    let c = r.w.clasp.sheet_challenge(&r.id, &4, &hash);
    let a = r.passkeys[4].approve(&r.w.env, &c);
    r.w.env.cost_estimate().budget().reset_unlimited();
    r.w.clasp.cast(&r.id, &4, &sheet, &a);
    let cast = r.w.env.cost_estimate().budget().cpu_instruction_cost();
    for j in (0..9).filter(|j| *j != 4) {
        r.cast(j, &[(j % 11) as u32; 16]);
    }
    r.w.env.cost_estimate().budget().reset_unlimited();
    r.w.clasp.totals(&r.id);
    let count = r.w.env.cost_estimate().budget().cpu_instruction_cost();
    std::println!(
        "sheet {} bytes, cast {}M, totals {}M",
        sheet.len(),
        cast / 1_000_000,
        count / 1_000_000
    );
    assert!(cast < 330_000_000 && count < 200_000_000, "{cast} {count}");
}
