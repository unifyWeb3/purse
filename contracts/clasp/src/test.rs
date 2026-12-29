//! Runs against the real Purse contract and real P-256 signatures. Only the two price sources are stand-ins.
use super::*;
use crate::purse::{EntryDestination, EntryStatus};
use p256::ecdsa::{signature::hazmat::PrehashSigner, Signature, SigningKey};
use sha2::{Digest, Sha256};
use soroban_sdk::{
    testutils::{Address as _, EnvTestConfig, Ledger},
    Bytes, U256,
};
use std::{format, vec::Vec as List};

pub const NOW: u64 = 1_800_000_000;
pub const DAY: u64 = 86_400;
pub const XLM: i128 = 10_000_000;

#[contract]
struct Reflector;
#[contractimpl]
impl Reflector {
    pub fn set(env: Env, price: i128, timestamp: u64) {
        env.storage().instance().set(&0u32, &(price, timestamp));
    }
    pub fn lastprice(
        env: Env,
        _asset: ::purse::ReflectorAsset,
    ) -> Option<::purse::ReflectorPriceData> {
        let (price, timestamp) = env.storage().instance().get(&0u32)?;
        Some(::purse::ReflectorPriceData { price, timestamp })
    }
    pub fn decimals() -> u32 {
        14
    }
}

mod redstone {
    use super::*;
    #[contract]
    pub struct Redstone;
    #[contractimpl]
    impl Redstone {
        pub fn put(env: Env, price: u128, ms: u64) {
            env.storage().instance().set(&0u32, &(price, ms));
        }
        pub fn read_price_data_for_feed(env: Env, _feed: String) -> ::purse::RedstonePriceData {
            let (price, ms): (u128, u64) = env.storage().instance().get(&0u32).unwrap();
            ::purse::RedstonePriceData {
                package_timestamp: ms,
                price: U256::from_u128(&env, price),
                write_timestamp: ms,
            }
        }
    }
}
use redstone::{Redstone, RedstoneClient};

pub struct Passkey(SigningKey);
impl Passkey {
    pub fn new(seed: u8) -> Self {
        Self(SigningKey::from_bytes(&[seed; 32].into()).unwrap())
    }
    pub fn public(&self, env: &Env) -> BytesN<65> {
        BytesN::from_array(
            env,
            self.0
                .verifying_key()
                .to_encoded_point(false)
                .as_bytes()
                .try_into()
                .unwrap(),
        )
    }
    /// What a browser returns for this challenge.
    pub fn approve(&self, env: &Env, challenge: &BytesN<32>) -> Assertion {
        self.approve_as(env, challenge, "webauthn.get", 0x1d)
    }
    pub fn approve_as(
        &self,
        env: &Env,
        challenge: &BytesN<32>,
        kind: &str,
        flags: u8,
    ) -> Assertion {
        let client = format!(
            r#"{{"type":"{kind}","challenge":"{}","origin":"https://purse-lime.vercel.app","crossOrigin":false}}"#,
            passkey::encode(&challenge.to_array())
        );
        let mut auth: List<u8> = Sha256::digest(b"purse-lime.vercel.app").to_vec();
        auth.extend([flags, 0, 0, 0, 1]);
        let mut signed = auth.clone();
        signed.extend(Sha256::digest(client.as_bytes()));
        let sig: Signature = self.0.sign_prehash(&Sha256::digest(&signed)).unwrap();
        let sig = sig.normalize_s().unwrap_or(sig);
        Assertion {
            authenticator_data: Bytes::from_slice(env, &auth),
            client_data: Bytes::from_slice(env, client.as_bytes()),
            signature: BytesN::from_array(env, &sig.to_bytes().into()),
        }
    }
}

pub struct World {
    pub env: Env,
    pub clasp: ClaspClient<'static>,
    pub purse: ::purse::PurseClient<'static>,
    pub xlm: token::Client<'static>,
    pub reflector: ReflectorClient<'static>,
    pub redstone: RedstoneClient<'static>,
    pub sponsor: Address,
    pub judges: [Passkey; 3],
}

impl World {
    pub fn new() -> Self {
        Self::within(Env::default())
    }
    pub fn within(env: Env) -> Self {
        env.mock_all_auths();
        env.ledger().set_timestamp(NOW);
        let admin = Address::generate(&env);
        let sponsor = Address::generate(&env);
        let sac = env
            .register_stellar_asset_contract_v2(admin.clone())
            .address();
        token::StellarAssetClient::new(&env, &sac).mint(&sponsor, &(100_000 * XLM));
        let reflector = env.register(Reflector, ());
        let redstone = env.register(Redstone, ());
        let purse = env.register(
            ::purse::Purse,
            (
                admin,
                reflector.clone(),
                redstone.clone(),
                sac.clone(),
                1u64,
            ),
        );
        let clasp = env.register(Clasp, (purse.clone(), sac.clone(), 101u64));
        let world = Self {
            clasp: ClaspClient::new(&env, &clasp),
            purse: ::purse::PurseClient::new(&env, &purse),
            xlm: token::Client::new(&env, &sac),
            reflector: ReflectorClient::new(&env, &reflector),
            redstone: RedstoneClient::new(&env, &redstone),
            sponsor,
            judges: [Passkey::new(1), Passkey::new(2), Passkey::new(3)],
            env,
        };
        world.price(10_000_000_000_000); // $0.10
        world
    }
    pub fn price(&self, price: i128) {
        let now = self.env.ledger().timestamp();
        self.reflector.set(&price, &now);
        self.redstone
            .put(&((price / 1_000_000) as u128), &(now * 1000));
    }
    pub fn later(&self, seconds: u64) {
        self.env
            .ledger()
            .set_timestamp(self.env.ledger().timestamp() + seconds);
    }
    pub fn text(&self, s: &str) -> String {
        String::from_str(&self.env, s)
    }
    fn panel(&self) -> Vec<Judge> {
        let mut v = Vec::new(&self.env);
        for (name, key) in ["Ife", "Bayo", "You"].iter().zip(&self.judges) {
            v.push_back(Judge {
                name: self.text(name),
                key: key.public(&self.env),
            });
        }
        v
    }
    /// $100.00 promised, 1,100 XLM locked (1,000 needed), two of three judges, a week to decide.
    pub fn lock(&self) -> u64 {
        self.clasp.lock(
            &self.sponsor,
            &self.text("Spring prizes"),
            &10_000,
            &self.panel(),
            &2,
            &(NOW + 7 * DAY),
            &(1_100 * XLM),
        )
    }
    fn wallet(&self, label: &str, cents: i128, to: &Address) -> NewEntry {
        NewEntry {
            label: self.text(label),
            usd_cents: cents,
            destination: EntryDestination::Wallet(to.clone()),
            deadline: 0,
        }
    }
    pub fn winners(&self) -> (Vec<NewEntry>, Address, Address) {
        let (a, b) = (Address::generate(&self.env), Address::generate(&self.env));
        (
            vec![
                &self.env,
                self.wallet("Ada", 7_000, &a),
                self.wallet("Bo", 3_000, &b),
            ],
            a,
            b,
        )
    }
    fn sign(&self, id: u64, judge: u32, list: &BytesN<32>, turn: u32) {
        let challenge = self.clasp.challenge(&id, &judge, list, &turn);
        self.clasp.sign(
            &id,
            &judge,
            list,
            &turn,
            &self.judges[judge as usize].approve(&self.env, &challenge),
        );
    }
    /// From here on nobody's permission is taken for granted.
    pub fn strict(&self) {
        self.env.set_auths(&[]);
    }
    pub fn held(&self) -> i128 {
        self.xlm.balance(&self.clasp.address)
    }
}

#[test]
fn enough_judges_open_it_and_nobody_else_is_asked() {
    let w = World::new();
    let id = w.lock();
    assert_eq!(
        (w.held(), w.xlm.balance(&w.sponsor)),
        (1_100 * XLM, 98_900 * XLM)
    );
    let (winners, a, b) = w.winners();
    let list = w.clasp.list_hash(&id, &winners);
    w.strict(); // no sponsor, no admin, no wallet from here on
    w.sign(id, 0, &list, 1);
    w.sign(id, 2, &list, 1);
    assert_eq!(w.clasp.open(&id, &winners), Opened::Paid(1));
    assert_eq!(
        (w.xlm.balance(&a), w.xlm.balance(&b), w.held()),
        (700 * XLM, 300 * XLM, 100 * XLM)
    );

    // It is an ordinary Purse run with an ordinary receipt, organized by the lock.
    let run = w.purse.get_run(&1).unwrap();
    assert_eq!(run.organizer, w.clasp.address);
    assert_eq!(run.receipt.get(0).unwrap().paid_stroops, 1_000 * XLM);

    // The rest goes back to the sponsor, whoever asks, and only once.
    assert_eq!(w.clasp.give_back(&id), 100 * XLM);
    assert_eq!((w.xlm.balance(&w.sponsor), w.held()), (99_000 * XLM, 0));
    assert!(w.clasp.try_give_back(&id).is_err() && w.clasp.try_open(&id, &winners).is_err());
}

#[test]
fn a_changed_list_doesnt_open_it() {
    let w = World::new();
    let id = w.lock();
    let (winners, a, _) = w.winners();
    let list = w.clasp.list_hash(&id, &winners);
    w.sign(id, 0, &list, 1);
    w.sign(id, 1, &list, 1);
    let thief = Address::generate(&w.env);
    let mut swapped = winners.clone();
    swapped.set(0, w.wallet("Ada", 7_000, &thief));
    let mut moved = winners.clone();
    moved.set(0, w.wallet("Ada", 6_000, &a));
    moved.set(1, w.wallet("Bo", 4_000, &a));
    let mut renamed = winners.clone();
    renamed.set(0, w.wallet("Eve", 7_000, &a));
    for bad in [swapped, moved, renamed, winners.slice(0..1)] {
        assert!(w.clasp.try_open(&id, &bad).is_err());
    }
    assert_eq!(w.held(), 1_100 * XLM);
}

#[test]
fn too_few_judges_or_the_same_one_twice_dont_open_it() {
    let w = World::new();
    let id = w.lock();
    let (winners, _, _) = w.winners();
    let list = w.clasp.list_hash(&id, &winners);
    w.sign(id, 1, &list, 1);
    w.sign(id, 1, &list, 2);
    assert_eq!(w.clasp.get_lock(&id).unwrap().votes.len(), 1);
    assert!(w.clasp.try_open(&id, &winners).is_err());
}

#[test]
fn a_judge_can_change_their_mind_and_the_old_signature_stays_dead() {
    let w = World::new();
    let id = w.lock();
    let (first, _, _) = w.winners();
    let (second, _, _) = w.winners();
    let (one, two) = (
        w.clasp.list_hash(&id, &first),
        w.clasp.list_hash(&id, &second),
    );
    let old = w.judges[0].approve(&w.env, &w.clasp.challenge(&id, &0, &one, &1));
    w.clasp.sign(&id, &0, &one, &1, &old);
    w.sign(id, 0, &two, 2);
    assert!(w.clasp.try_sign(&id, &0, &one, &1, &old).is_err());
    w.sign(id, 1, &one, 1);
    assert!(
        w.clasp.try_open(&id, &first).is_err(),
        "only one judge still stands by the first list"
    );
    w.sign(id, 1, &two, 2);
    assert_eq!(w.clasp.open(&id, &second), Opened::Paid(1));
}

// A judge of this entry, 29 December: after two of three agree, either of them signs another list. The
// lock no longer opened, and a sponsor who controls that judge could take the money back at once.
#[test]
fn one_judge_cant_undo_an_agreement() {
    let w = World::new();
    let id = w.lock();
    let (winners, a, _) = w.winners();
    let (others, _, _) = w.winners();
    let (list, other) = (
        w.clasp.list_hash(&id, &winners),
        w.clasp.list_hash(&id, &others),
    );
    w.sign(id, 0, &list, 1);
    w.sign(id, 1, &list, 1);
    w.sign(id, 1, &other, 2);
    let r = w.clasp.ready(&id, &winners);
    assert_eq!(
        (r.signed, r.agreed, r.free_after),
        (1, true, NOW + 14 * DAY)
    );
    w.later(7 * DAY + 1);
    w.price(10_000_000_000_000);
    assert!(w.clasp.try_give_back(&id).is_err());
    assert!(w.clasp.try_open(&id, &others).is_err());
    assert_eq!(w.clasp.open(&id, &winners), Opened::Paid(1));
    assert_eq!(w.xlm.balance(&a), 700 * XLM);
}

#[test]
fn as_many_judges_can_correct_a_list_without_starting_the_clock_again() {
    let w = World::new();
    let id = w.lock();
    let (wrong, _, _) = w.winners();
    let (right, a, _) = w.winners();
    let (one, two) = (
        w.clasp.list_hash(&id, &wrong),
        w.clasp.list_hash(&id, &right),
    );
    w.sign(id, 0, &one, 1);
    w.sign(id, 1, &one, 1);
    w.later(8 * DAY);
    w.price(10_000_000_000_000);
    w.sign(id, 1, &two, 2);
    assert!(w.clasp.ready(&id, &wrong).agreed, "one judge isn't enough");
    w.sign(id, 2, &two, 1);
    assert!(w.clasp.try_open(&id, &wrong).is_err());
    assert_eq!(w.clasp.ready(&id, &right).free_after, NOW + 14 * DAY);
    w.clasp.open(&id, &right);
    assert_eq!(w.xlm.balance(&a), 700 * XLM);
}

#[test]
fn a_signature_is_worth_nothing_anywhere_else() {
    let w = World::new();
    let (id, other) = (w.lock(), w.lock());
    let (winners, _, _) = w.winners();
    let list = w.clasp.list_hash(&id, &winners);
    assert_ne!(list, w.clasp.list_hash(&other, &winners));
    let good = w.judges[0].approve(&w.env, &w.clasp.challenge(&id, &0, &list, &1));
    assert!(
        w.clasp.try_sign(&other, &0, &list, &1, &good).is_err(),
        "another lock"
    );
    assert!(
        w.clasp.try_sign(&id, &1, &list, &1, &good).is_err(),
        "another judge"
    );
    assert!(
        w.clasp.try_sign(&id, &0, &list, &2, &good).is_err(),
        "another turn"
    );
    assert!(
        w.clasp
            .try_sign(&id, &0, &w.clasp.list_hash(&other, &winners), &1, &good)
            .is_err(),
        "another list"
    );
    let twin = ClaspClient::new(
        &w.env,
        &w.env.register(
            Clasp,
            (w.purse.address.clone(), w.xlm.address.clone(), 101u64),
        ),
    );
    twin.lock(
        &w.sponsor,
        &w.text("Twin"),
        &10_000,
        &w.panel(),
        &2,
        &(NOW + DAY),
        &(1_100 * XLM),
    );
    assert!(
        twin.try_sign(&1, &0, &list, &1, &good).is_err(),
        "another contract"
    );
    w.clasp.sign(&id, &0, &list, &1, &good);
}

#[test]
fn only_a_confirmed_passkey_approval_counts() {
    let w = World::new();
    let id = w.lock();
    let (winners, _, _) = w.winners();
    let list = w.clasp.list_hash(&id, &winners);
    let challenge = w.clasp.challenge(&id, &0, &list, &1);
    let me = &w.judges[0];
    let refused = |a: Assertion| assert!(w.clasp.try_sign(&id, &0, &list, &1, &a).is_err());
    refused(me.approve_as(&w.env, &challenge, "webauthn.create", 0x1d));
    refused(me.approve_as(&w.env, &challenge, "webauthn.get", 0x01)); // present, but no fingerprint, face or PIN
    refused(me.approve_as(&w.env, &challenge, "webauthn.get", 0x04));
    refused(me.approve(&w.env, &BytesN::from_array(&w.env, &[7; 32])));
    refused(w.judges[1].approve(&w.env, &challenge));
    let mut cut = me.approve(&w.env, &challenge);
    cut.client_data = cut.client_data.slice(0..60);
    refused(cut);
    let mut bent = me.approve(&w.env, &challenge);
    bent.authenticator_data.set(36, 9);
    refused(bent);
}

#[test]
fn the_sponsor_cant_leave_early_or_lock_too_little() {
    let w = World::new();
    let lock = |needed: u32, by: u64, stroops: i128, cents: i128| {
        w.clasp
            .try_lock(
                &w.sponsor,
                &w.text("P"),
                &cents,
                &w.panel(),
                &needed,
                &by,
                &stroops,
            )
            .is_err()
    };
    assert!(
        lock(2, NOW + DAY, 1_000 * XLM - 1, 10_000),
        "one stroop short of the promise"
    );
    assert!(lock(0, NOW + DAY, 1_000 * XLM, 10_000) && lock(4, NOW + DAY, 1_000 * XLM, 10_000));
    assert!(lock(2, NOW, 1_000 * XLM, 10_000) && lock(2, NOW + 151 * DAY, 1_000 * XLM, 10_000));
    assert!(lock(2, NOW + DAY, 1_000 * XLM, 0));
    assert!(
        !lock(3, NOW + 150 * DAY, 1_000 * XLM, 10_000),
        "exactly enough is enough"
    );
    let id = w.lock();
    assert!(w.clasp.try_give_back(&id).is_err());
    w.later(7 * DAY);
    assert!(
        w.clasp.try_give_back(&id).is_err(),
        "the last second still belongs to the judges"
    );
    w.later(1);
    assert_eq!(w.clasp.give_back(&id), 1_100 * XLM);
    assert_eq!(w.xlm.balance(&w.sponsor), 99_000 * XLM);
    let (winners, _, _) = w.winners();
    let list = w.clasp.list_hash(&id, &winners);
    let a = w.judges[0].approve(&w.env, &w.clasp.challenge(&id, &0, &list, &1));
    assert!(
        w.clasp.try_sign(&id, &0, &list, &1, &a).is_err(),
        "it was returned"
    );
}

#[test]
fn judges_who_are_late_can_still_open_it_until_the_money_is_gone() {
    let w = World::new();
    let id = w.lock();
    let (winners, a, _) = w.winners();
    let list = w.clasp.list_hash(&id, &winners);
    w.later(8 * DAY);
    w.price(10_000_000_000_000);
    w.sign(id, 0, &list, 1);
    w.sign(id, 1, &list, 1);
    // Their winners get a whole week too, counted from the late agreement.
    w.later(7 * DAY);
    assert!(w.clasp.try_give_back(&id).is_err());
    w.price(10_000_000_000_000);
    w.clasp.open(&id, &winners);
    assert_eq!(w.xlm.balance(&a), 700 * XLM);
}

#[test]
fn it_pays_the_whole_promise_or_nothing() {
    let w = World::new();
    let id = w.lock();
    let a = Address::generate(&w.env);
    for cents in [9_999, 10_001] {
        let short = vec![&w.env, w.wallet("Ada", cents, &a)];
        let list = w.clasp.list_hash(&id, &short);
        let turn = cents as u32;
        w.sign(id, 0, &list, turn);
        w.sign(id, 1, &list, turn);
        assert_eq!(
            w.clasp.ready(&id, &short).signed,
            2,
            "it isn't the signatures"
        );
        assert!(w.clasp.try_open(&id, &short).is_err());
    }
}

#[test]
fn a_bad_price_pays_nobody_and_anyone_can_try_again() {
    let w = World::new();
    let id = w.lock();
    let (winners, a, _) = w.winners();
    let list = w.clasp.list_hash(&id, &winners);
    w.sign(id, 0, &list, 1);
    w.sign(id, 1, &list, 1);
    w.later(7 * 3_600); // RedStone's price is now older than 6 hours
    w.strict();
    assert_eq!(w.clasp.open(&id, &winners), Opened::Refused(1));
    assert_eq!((w.held(), w.xlm.balance(&a)), (1_100 * XLM, 0));
    assert_eq!(
        w.purse.get_run(&1).unwrap().refusals.len(),
        1,
        "the refusal is on record"
    );
    w.price(9_500_000_000_000);
    assert_eq!(
        w.clasp.open(&id, &winners),
        Opened::Paid(2),
        "a clean run, whatever happened to the first"
    );
    assert!(w.purse.get_run(&2).unwrap().refusals.is_empty());
}

#[test]
fn when_xlm_falls_too_far_anyone_can_top_it_up() {
    let w = World::new();
    let id = w.lock();
    let (winners, _, _) = w.winners();
    let list = w.clasp.list_hash(&id, &winners);
    w.sign(id, 0, &list, 1);
    w.sign(id, 1, &list, 1);
    w.price(8_000_000_000_000); // $100 is 1,250 XLM now
    assert!(w.clasp.try_open(&id, &winners).is_err());
    w.clasp.add(&w.sponsor, &id, &(150 * XLM));
    assert_eq!(w.clasp.open(&id, &winners), Opened::Paid(1));
    assert_eq!((w.held(), w.clasp.get_lock(&id).unwrap().held), (0, 0));
}

#[test]
fn one_locks_money_never_pays_for_another() {
    let w = World::new();
    let (id, other) = (w.lock(), w.lock());
    let (winners, _, _) = w.winners();
    let list = w.clasp.list_hash(&id, &winners);
    w.sign(id, 0, &list, 1);
    w.sign(id, 1, &list, 1);
    w.price(8_000_000_000_000);
    assert_eq!(w.held(), 2_200 * XLM, "together there is enough");
    assert!(
        w.clasp.try_open(&id, &winners).is_err(),
        "but not in this lock"
    );
    assert_eq!(w.clasp.get_lock(&other).unwrap().held, 1_100 * XLM);
}

#[test]
fn an_unclaimed_prize_comes_back_to_the_sponsor() {
    let w = World::new();
    let id = w.lock();
    let a = Address::generate(&w.env);
    let link = NewEntry {
        label: w.text("Student"),
        usd_cents: 3_000,
        destination: EntryDestination::Claim(BytesN::from_array(&w.env, &[5; 32])),
        deadline: NOW + 30 * DAY,
    };
    let winners = vec![&w.env, w.wallet("Ada", 7_000, &a), link];
    let list = w.clasp.list_hash(&id, &winners);
    w.sign(id, 0, &list, 1);
    w.sign(id, 1, &list, 1);
    w.strict();
    w.clasp.open(&id, &winners);
    assert_eq!(w.clasp.give_back(&id), 100 * XLM);
    assert!(
        w.clasp.try_unclaimed(&id, &1).is_err(),
        "the winner still has time"
    );
    assert!(
        w.clasp.try_unclaimed(&id, &0).is_err(),
        "paid prizes stay paid"
    );
    w.later(31 * DAY);
    w.clasp.unclaimed(&id, &1);
    assert_eq!(w.clasp.give_back(&id), 300 * XLM);
    assert_eq!(w.held(), 0);
    let run = w.purse.get_run(&1).unwrap();
    assert_eq!(
        format!("{:?}", run.entries.get(1).unwrap().status),
        format!("{:?}", EntryStatus::Reclaimed)
    );
}

#[test]
fn twenty_winners_and_nine_judges_fit() {
    let w = World::new();
    let keys: List<Passkey> = (10..19).map(Passkey::new).collect();
    let mut panel = Vec::new(&w.env);
    for k in &keys {
        panel.push_back(Judge {
            name: w.text("Judge with a name of thirty chars"),
            key: k.public(&w.env),
        });
    }
    let id = w.clasp.lock(
        &w.sponsor,
        &w.text("Big"),
        &20_000,
        &panel,
        &9,
        &(NOW + DAY),
        &(2_000 * XLM),
    );
    let mut winners = Vec::new(&w.env);
    for _ in 0..20 {
        winners.push_back(w.wallet(
            "Somebody with a long label, here",
            1_000,
            &Address::generate(&w.env),
        ));
    }
    let list = w.clasp.list_hash(&id, &winners);
    for (i, k) in keys.iter().enumerate() {
        let c = w.clasp.challenge(&id, &(i as u32), &list, &1);
        w.clasp
            .sign(&id, &(i as u32), &list, &1, &k.approve(&w.env, &c));
    }
    w.env.cost_estimate().budget().reset_unlimited();
    w.clasp.open(&id, &winners);
    assert_eq!(w.held(), 0);
}

// A reviewer on 29 December: the judges agree on the last day, and the sponsor sends `give_back`
// a second after the deadline, before anyone has opened the lock.
#[test]
fn once_the_judges_agree_the_sponsor_cant_win_the_race() {
    let w = World::new();
    let (id, split) = (w.lock(), w.lock());
    let (winners, a, _) = w.winners();
    let list = w.clasp.list_hash(&id, &winners);
    assert_eq!(w.clasp.ready(&id, &winners).free_after, NOW + 7 * DAY);
    w.sign(id, 0, &list, 1);
    w.sign(id, 1, &list, 1);
    // In the other lock two judges signed, but not the same list.
    let (others, _, _) = w.winners();
    w.sign(split, 0, &w.clasp.list_hash(&split, &winners), 1);
    w.sign(split, 1, &w.clasp.list_hash(&split, &others), 1);
    w.later(7 * DAY + 1);
    w.price(10_000_000_000_000);
    assert!(w.clasp.try_give_back(&id).is_err());
    assert_eq!(w.clasp.give_back(&split), 1_100 * XLM);
    w.later(7 * DAY - 1);
    assert!(w.clasp.try_give_back(&id).is_err());
    w.price(10_000_000_000_000);
    w.clasp.open(&id, &winners);
    assert_eq!(w.xlm.balance(&a), 700 * XLM);
}

#[test]
fn an_agreed_list_that_cant_be_paid_doesnt_trap_the_money() {
    let w = World::new();
    let id = w.lock();
    let link = NewEntry {
        label: w.text("Student"),
        usd_cents: 10_000,
        destination: EntryDestination::Claim(BytesN::from_array(&w.env, &[5; 32])),
        deadline: NOW + 1_000 * DAY,
    };
    let winners = vec![&w.env, link];
    let list = w.clasp.list_hash(&id, &winners);
    w.sign(id, 0, &list, 1);
    w.sign(id, 1, &list, 1);
    assert!(
        w.clasp.try_open(&id, &winners).is_err(),
        "a claim of almost three years"
    );
    w.later(14 * DAY + 1);
    assert_eq!(w.clasp.give_back(&id), 1_100 * XLM);
}

#[test]
fn ready_says_what_is_missing() {
    let w = World::new();
    let id = w.lock();
    let (winners, _, _) = w.winners();
    let r = w.clasp.ready(&id, &winners);
    assert_eq!(
        (r.signed, r.needed, r.cents, r.stroops, r.held),
        (0, 2, 10_000, 1_000 * XLM, 1_100 * XLM)
    );
    w.sign(id, 0, &r.list, 1);
    assert_eq!(w.clasp.ready(&id, &winners).signed, 1);
    w.later(7 * 3_600);
    assert_eq!(
        w.clasp.ready(&id, &winners).stroops,
        0,
        "no price Purse trusts"
    );
}

pub fn next_rand(state: u64) -> u64 {
    let mut x = state;
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    x
}

/// Two locks, two rival lists, three judges and everybody's worst timing. Each action's result is
/// compared with a plain model of the rules, and after each one every stroop is accounted for.
#[test]
fn the_rules_hold_after_any_order_of_actions() {
    #[derive(Clone, Copy, PartialEq, Debug)]
    enum End {
        Open,
        Paid(usize),
        Back,
    }
    let (mut paid, mut returned, mut refused) = (0, 0, 0);
    for seed in 1..=25u64 {
        // No snapshot files: this makes thousands of calls.
        let w = World::within(Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        }));
        let mut state = seed.wrapping_mul(0x9E37_79B9_7F4A_7C15);
        let mut roll = |sides: u64| {
            state = next_rand(state);
            state % sides
        };
        let ids = [w.lock(), w.lock()];
        let lists = [w.winners(), w.winners()];
        let hash = |lock: usize, list: usize| w.clasp.list_hash(&ids[lock], &lists[list].0);
        // The model: each judge's newest list and turn, each lock's money and how it ended.
        let mut votes = [[None::<usize>; 3]; 2];
        let mut turns = [[0u32; 3]; 2];
        let mut held = [1_100 * XLM; 2];
        let mut end = [End::Open; 2];
        let mut dollars = [[0i128; 2]; 2];
        let mut agreed = [None::<(usize, u64)>; 2];
        w.strict();
        for step in 0..45 {
            let (l, list, judge) = (roll(2) as usize, roll(2) as usize, roll(3) as usize);
            let now = w.env.ledger().timestamp();
            let deadline = match agreed[l] {
                Some((_, since)) => since.max(NOW + 7 * DAY) + 7 * DAY,
                None => NOW + 7 * DAY,
            };
            let what = format!("seed {seed}, step {step}, lock {l}, list {list}, judge {judge}");
            match roll(10) {
                0..=3 => {
                    // Sometimes an old turn, sometimes another judge's passkey.
                    let turn = (turns[l][judge] + 1).saturating_sub(roll(4).min(1) as u32 ^ 1);
                    let hand = if roll(6) == 0 { (judge + 1) % 3 } else { judge };
                    let h = hash(l, list);
                    let c = w.clasp.challenge(&ids[l], &(judge as u32), &h, &turn);
                    let a = w.judges[hand].approve(&w.env, &c);
                    let done = w.clasp.try_sign(&ids[l], &(judge as u32), &h, &turn, &a);
                    let newer = votes[l][judge].is_none() || turn > turns[l][judge];
                    let right = end[l] == End::Open && hand == judge && newer;
                    assert_eq!(done.is_ok(), right, "sign: {what}");
                    if right {
                        votes[l][judge] = Some(list);
                        turns[l][judge] = turn;
                        if votes[l].iter().filter(|v| **v == Some(list)).count() >= 2 {
                            let since = agreed[l].map_or(now, |(_, since)| since);
                            agreed[l] = Some((list, since));
                        }
                    }
                }
                4..=6 => {
                    let fresh = roll(4) != 0;
                    if fresh {
                        w.price(10_000_000_000_000);
                    } else {
                        w.reflector.set(&10_000_000_000_000, &(now - 2_000));
                    }
                    let done = w.clasp.try_open(&ids[l], &lists[list].0);
                    let allowed = end[l] == End::Open && agreed[l].is_some_and(|(k, _)| k == list);
                    assert_eq!(done.is_ok(), allowed, "open: {what}");
                    if allowed && fresh {
                        assert!(matches!(done, Ok(Ok(Opened::Paid(_)))), "{what}");
                        end[l] = End::Paid(list);
                        held[l] -= 1_000 * XLM;
                        dollars[list][0] += 700 * XLM;
                        dollars[list][1] += 300 * XLM;
                        paid += 1;
                    } else if allowed {
                        assert!(matches!(done, Ok(Ok(Opened::Refused(_)))), "{what}");
                        refused += 1;
                    }
                }
                7 | 8 => {
                    let done = w.clasp.try_give_back(&ids[l]);
                    let allowed = held[l] > 0 && (end[l] != End::Open || now > deadline);
                    assert_eq!(done.is_ok(), allowed, "give back: {what}");
                    if allowed {
                        held[l] = 0;
                        if end[l] == End::Open {
                            end[l] = End::Back;
                            returned += 1;
                        }
                    }
                }
                _ => w.later(roll(8) * DAY),
            }
            // One lock's money never covers another's, and only signed winners ever get any.
            assert_eq!(w.held(), held[0] + held[1], "held: {what}");
            let mut out = 0;
            for (k, (_, a, b)) in lists.iter().enumerate() {
                let got = [w.xlm.balance(a), w.xlm.balance(b)];
                assert_eq!(got, dollars[k], "winners: {what}");
                out += got[0] + got[1];
            }
            let everything = w.xlm.balance(&w.sponsor) + w.held() + out;
            assert_eq!(everything, 100_000 * XLM, "every stroop: {what}");
        }
    }
    // The walk really went everywhere.
    assert!(
        paid > 10 && returned > 5 && refused > 3,
        "{paid} {returned} {refused}"
    );
}
