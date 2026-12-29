#![no_std]
//! Clasp keeps a purse shut until the judges open it.
//!
//! A sponsor locks the prize money before the judging, in public. After that only two things can
//! happen to it: it pays exactly the winners that enough judges signed with their passkeys, all the
//! promised dollars and no fewer, or, if nobody was paid by the deadline, it goes back. The sponsor
//! can't change the list, stop the payment or leave early, and neither can we. Nor can one judge who
//! thinks again: an agreement stands until as many judges agree on another list.
//!
//! The payment itself is an ordinary Purse run, with this contract as its organizer. So the rate,
//! the refusals, the claim links and the receipt are the ones Purse already has.

#[cfg(test)]
extern crate std;

mod passkey;
mod purse;

use passkey::Assertion;
use purse::{NewEntry, PayOutcome, PurseClient, RateQuote};
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractevent, contractimpl, contracttype, token, vec,
    xdr::ToXdr,
    Address, BytesN, Env, IntoVal, String, Symbol, Vec,
};

const LEDGERS_PER_DAY: u32 = 17_280;
/// Every write keeps the lock and this contract for 180 days, the most the network allows.
const KEEP: u32 = 180 * LEDGERS_PER_DAY;
const TOP_UP_BELOW: u32 = KEEP - LEDGERS_PER_DAY;

const MAX_JUDGES: u32 = 9;
/// What Purse pays in one transaction.
const MAX_WINNERS: u32 = 20;
const DAY: u64 = 86_400;
/// The prize money can't be trapped for ever behind judges who never decide. Shorter than `KEEP`, so
/// a lock is still there when its deadline comes.
const LONGEST: u64 = 150 * DAY;
/// Once enough judges have agreed on a list, the winners have at least this long to be paid.
/// Otherwise a sponsor could take the money back a second before they are.
const GRACE: u64 = 7 * DAY;
/// A winner may take this long to claim, so that what nobody claims comes back in this lifetime.
const LONGEST_CLAIM: u64 = 120 * DAY;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Judge {
    pub name: String,
    /// The passkey's public key: an uncompressed P-256 point.
    pub key: BytesN<65>,
}

/// A judge's latest word: the list they signed, and when.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Vote {
    pub judge: u32,
    pub list: BytesN<32>,
    /// Counts up for each judge, so an older signature can't be played back over a newer one.
    pub turn: u32,
    pub at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum State {
    Locked,
    /// Paid by this Purse run.
    Paid(u64),
    Returned,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Lock {
    pub id: u64,
    pub sponsor: Address,
    pub name: String,
    pub promised_cents: i128,
    /// XLM held for this lock, in stroops.
    pub held: i128,
    pub judges: Vec<Judge>,
    pub needed: u32,
    pub locked_at: u64,
    /// Until then the sponsor can't take the money back.
    pub decide_by: u64,
    pub votes: Vec<Vote>,
    /// The list that enough judges signed. One of them signing something else later doesn't undo it.
    pub agreed: Option<BytesN<32>>,
    /// When the judges first agreed, or 0. A corrected list doesn't start the clock again, so judges
    /// can't keep the sponsor's money waiting for ever.
    pub agreed_at: u64,
    pub state: State,
}

#[contracttype]
pub enum Key {
    Purse,
    Xlm,
    Next,
    Lock(u64),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Opened {
    Paid(u64),
    /// Purse refused the price, and this run says why. Nothing moved, and anyone can try again.
    Refused(u64),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Ready {
    pub list: BytesN<32>,
    pub signed: u32,
    pub needed: u32,
    /// Is this the list `open` pays?
    pub agreed: bool,
    /// What the list pays, against the lock's promise.
    pub cents: i128,
    /// XLM it takes at this moment's rate; 0 when Purse trusts no price right now.
    pub stroops: i128,
    pub held: i128,
    /// When the sponsor may take the money back if nobody was paid.
    pub free_after: u64,
}

#[contractevent(topics = ["locked"], data_format = "vec")]
pub struct LockedEvent {
    #[topic]
    pub id: u64,
    pub sponsor: Address,
    pub promised_cents: i128,
    pub stroops: i128,
}

#[contractevent(topics = ["signed"], data_format = "vec")]
pub struct SignedEvent {
    #[topic]
    pub id: u64,
    pub judge: u32,
    pub list: BytesN<32>,
}

#[contractevent(topics = ["opened"], data_format = "vec")]
pub struct OpenedEvent {
    #[topic]
    pub id: u64,
    pub run: u64,
    pub list: BytesN<32>,
}

#[contractevent(topics = ["returned"], data_format = "vec")]
pub struct ReturnedEvent {
    #[topic]
    pub id: u64,
    pub stroops: i128,
}

#[contract]
pub struct Clasp;

#[contractimpl]
impl Clasp {
    /// `first` is the first lock's number, above every number of a contract this one replaces.
    pub fn __constructor(env: Env, purse: Address, xlm: Address, first: u64) {
        assert!(first > 0, "locks count from 1");
        env.storage().instance().set(&Key::Purse, &purse);
        env.storage().instance().set(&Key::Xlm, &xlm);
        env.storage().instance().set(&Key::Next, &first);
    }

    /// Lock prize money. The amount must cover the promised dollars at this moment's rate, so a
    /// promise that isn't funded can't be shown as one.
    #[allow(clippy::too_many_arguments)]
    pub fn lock(
        env: Env,
        sponsor: Address,
        name: String,
        promised_cents: i128,
        judges: Vec<Judge>,
        needed: u32,
        decide_by: u64,
        stroops: i128,
    ) -> u64 {
        sponsor.require_auth();
        let now = env.ledger().timestamp();
        assert!(
            !name.is_empty() && name.len() <= 64,
            "name needs 1 to 64 bytes"
        );
        assert!(promised_cents > 0, "promise must be positive");
        assert!(
            !judges.is_empty() && judges.len() <= MAX_JUDGES,
            "1 to 9 judges"
        );
        assert!(
            needed > 0 && needed <= judges.len(),
            "needed must be 1 to all judges"
        );
        assert!(
            decide_by > now && decide_by <= now + LONGEST,
            "decide within 150 days"
        );
        for i in 0..judges.len() {
            let judge = judges.get(i).expect("judge");
            assert!(
                !judge.name.is_empty() && judge.name.len() <= 64,
                "judge name needs 1 to 64 bytes"
            );
            assert!(
                judge.key.get(0) == Some(4),
                "judge key must be an uncompressed point"
            );
            for j in 0..i {
                assert!(
                    judges.get(j).expect("judge").key != judge.key,
                    "same judge twice"
                );
            }
        }
        assert!(
            stroops >= worth(price(&env), promised_cents),
            "too little XLM for the promise"
        );

        let id: u64 = env.storage().instance().get(&Key::Next).expect("next");
        env.storage().instance().set(&Key::Next, &(id + 1));
        xlm(&env).transfer(&sponsor, env.current_contract_address(), &stroops);
        save(
            &env,
            &Lock {
                id,
                sponsor: sponsor.clone(),
                name,
                promised_cents,
                held: stroops,
                judges,
                needed,
                locked_at: now,
                decide_by,
                votes: Vec::new(&env),
                agreed: None,
                agreed_at: 0,
                state: State::Locked,
            },
        );
        LockedEvent {
            id,
            sponsor,
            promised_cents,
            stroops,
        }
        .publish(&env);
        id
    }

    /// Anyone can add XLM, for example when its price has fallen.
    pub fn add(env: Env, from: Address, id: u64, stroops: i128) {
        from.require_auth();
        assert!(stroops > 0, "amount must be positive");
        let mut lock = load(&env, id);
        assert!(lock.state == State::Locked, "not locked");
        xlm(&env).transfer(&from, env.current_contract_address(), &stroops);
        lock.held = lock.held.checked_add(stroops).expect("overflow");
        save(&env, &lock);
    }

    /// Record a judge's signature. Anyone can deliver it: the passkey is what counts. A judge can
    /// sign another list until the money has moved, and only their newest signature counts. Once
    /// enough of them agree, only as many judges agreeing on another list can change what is paid.
    pub fn sign(env: Env, id: u64, judge: u32, list: BytesN<32>, turn: u32, assertion: Assertion) {
        let mut lock = load(&env, id);
        assert!(lock.state == State::Locked, "not locked");
        let key = lock.judges.get(judge).expect("no such judge").key;
        let before = lock.votes.iter().position(|v| v.judge == judge);
        if let Some(i) = before {
            assert!(
                turn > lock.votes.get(i as u32).expect("vote").turn,
                "an older signature"
            );
        }
        let challenge = Self::challenge(env.clone(), id, judge, list.clone(), turn);
        passkey::verify(&env, &key, &challenge, &assertion);
        let vote = Vote {
            judge,
            list: list.clone(),
            turn,
            at: env.ledger().timestamp(),
        };
        match before {
            Some(i) => lock.votes.set(i as u32, vote),
            None => lock.votes.push_back(vote),
        }
        if signatures(&lock, &list) >= lock.needed {
            if lock.agreed.is_none() {
                lock.agreed_at = env.ledger().timestamp();
            }
            lock.agreed = Some(list.clone());
        }
        save(&env, &lock);
        SignedEvent { id, judge, list }.publish(&env);
    }

    /// Pay the winners the judges signed. Anyone can call it, so once enough judges have signed,
    /// nobody has to be asked. It all happens in this transaction, or nothing does.
    pub fn open(env: Env, id: u64, winners: Vec<NewEntry>) -> Opened {
        let mut lock = load(&env, id);
        assert!(lock.state == State::Locked, "not locked");
        let list = Self::list_hash(env.clone(), id, winners.clone());
        assert!(
            is_agreed(&lock, &list),
            "not enough judges signed this list"
        );
        assert!(winners.len() <= MAX_WINNERS, "at most 20 winners");
        let mut dollars: i128 = 0;
        for w in winners.iter() {
            assert!(
                w.deadline <= env.ledger().timestamp() + LONGEST_CLAIM,
                "claims must end within 120 days"
            );
            dollars = dollars.checked_add(w.usd_cents).expect("overflow");
        }
        assert!(
            dollars == lock.promised_cents,
            "the list must pay the whole promise"
        );

        let me = env.current_contract_address();
        let purse = purse(&env);
        let purse_id = purse.address.clone();
        // A new run for every try. A refusal stays on record in its own run, and nobody can fill the
        // next one with refusals until it is too big to pay.
        let run = purse.create_run(&me, &lock.name, &winners);

        // Purse reads the price again a moment later in this same ledger, so it can only get the same
        // one. This contract therefore knows to the stroop what Purse will take, and allows no more.
        let mut total: i128 = 0;
        if let RateQuote::Fresh(proof) = purse.get_rate() {
            for w in winners.iter() {
                total += worth(proof.median_price, w.usd_cents);
            }
            assert!(total <= lock.held, "the lock needs more XLM first");
            env.authorize_as_current_contract(vec![
                &env,
                InvokerContractAuthEntry::Contract(SubContractInvocation {
                    context: ContractContext {
                        contract: xlm(&env).address,
                        fn_name: Symbol::new(&env, "transfer"),
                        args: (me, purse_id, total).into_val(&env),
                    },
                    sub_invocations: Vec::new(&env),
                }),
            ]);
        }
        let mut all: Vec<u32> = Vec::new(&env);
        for i in 0..winners.len() {
            all.push_back(i);
        }
        match purse.pay_run(&run, &all) {
            PayOutcome::Paid(receipt) => {
                lock.held -= receipt.paid_stroops;
                lock.state = State::Paid(run);
                save(&env, &lock);
                OpenedEvent { id, run, list }.publish(&env);
                Opened::Paid(run)
            }
            PayOutcome::Refused(_) => {
                save(&env, &lock); // unchanged, but kept for another 180 days
                Opened::Refused(run)
            }
        }
    }

    /// Give the sponsor what isn't owed to a winner: the rest after a payment, or everything when the
    /// deadline passed without one. Anyone can call it, and it can only go to the sponsor.
    pub fn give_back(env: Env, id: u64) -> i128 {
        let mut lock = load(&env, id);
        if lock.state == State::Locked {
            assert!(
                env.ledger().timestamp() > free_after(&lock),
                "the judges still have time"
            );
            lock.state = State::Returned;
        }
        let stroops = lock.held;
        assert!(stroops > 0, "nothing to give back");
        lock.held = 0;
        save(&env, &lock);
        xlm(&env).transfer(&env.current_contract_address(), &lock.sponsor, &stroops);
        ReturnedEvent { id, stroops }.publish(&env);
        stroops
    }

    /// A prize nobody claimed before its deadline comes back here, for `give_back`.
    pub fn unclaimed(env: Env, id: u64, winner: u32) {
        let mut lock = load(&env, id);
        let State::Paid(run) = lock.state else {
            panic!("not paid")
        };
        lock.held += purse(&env).reclaim(&run, &winner);
        save(&env, &lock);
    }

    /// Everything `open` would ask about this list, without doing it.
    pub fn ready(env: Env, id: u64, winners: Vec<NewEntry>) -> Ready {
        let lock = load(&env, id);
        let list = Self::list_hash(env.clone(), id, winners.clone());
        let mut cents: i128 = 0;
        let mut stroops: i128 = 0;
        let rate = match purse(&env).get_rate() {
            RateQuote::Fresh(proof) => proof.median_price,
            RateQuote::Refused(_) => 0,
        };
        for w in winners.iter() {
            cents += w.usd_cents;
            if rate > 0 {
                stroops += worth(rate, w.usd_cents);
            }
        }
        Ready {
            signed: signatures(&lock, &list),
            needed: lock.needed,
            agreed: is_agreed(&lock, &list),
            list,
            cents,
            stroops,
            held: lock.held,
            free_after: free_after(&lock),
        }
    }

    pub fn get_lock(env: Env, id: u64) -> Option<Lock> {
        env.storage().persistent().get(&Key::Lock(id))
    }

    /// What a list of winners is called when judges sign it. It names this contract and this lock, so
    /// a signature is worth nothing anywhere else.
    pub fn list_hash(env: Env, id: u64, winners: Vec<NewEntry>) -> BytesN<32> {
        let text = (
            Symbol::new(&env, "purse_clasp_list_v1"),
            env.current_contract_address(),
            id,
            winners,
        );
        env.crypto().sha256(&text.to_xdr(&env)).into()
    }

    /// What a judge's passkey signs.
    pub fn challenge(env: Env, id: u64, judge: u32, list: BytesN<32>, turn: u32) -> BytesN<32> {
        let text = (
            Symbol::new(&env, "purse_clasp_sign_v1"),
            env.ledger().network_id(),
            env.current_contract_address(),
            id,
            judge,
            list,
            turn,
        );
        env.crypto().sha256(&text.to_xdr(&env)).into()
    }
}

/// How many judges stand by this list right now.
fn signatures(lock: &Lock, list: &BytesN<32>) -> u32 {
    lock.votes.iter().filter(|v| v.list == *list).count() as u32
}

fn is_agreed(lock: &Lock, list: &BytesN<32>) -> bool {
    lock.agreed.as_ref() == Some(list)
}

/// The sponsor's money is free after the deadline. When the judges agreed on a list, the winners get
/// a week from the deadline, or from a later agreement, to be paid first.
fn free_after(lock: &Lock) -> u64 {
    if lock.agreed.is_some() {
        lock.decide_by.max(lock.agreed_at) + GRACE
    } else {
        lock.decide_by
    }
}

fn purse(env: &Env) -> PurseClient<'_> {
    let address: Address = env.storage().instance().get(&Key::Purse).expect("purse");
    PurseClient::new(env, &address)
}

fn xlm(env: &Env) -> token::Client<'_> {
    let address: Address = env.storage().instance().get(&Key::Xlm).expect("xlm");
    token::Client::new(env, &address)
}

/// The rate Purse would pay at now. No price, no promise.
fn price(env: &Env) -> i128 {
    match purse(env).get_rate() {
        RateQuote::Fresh(proof) => proof.median_price,
        RateQuote::Refused(_) => panic!("Purse has no price it trusts right now"),
    }
}

/// Purse's own sum: floor(cents * 10^19 / price).
fn worth(price: i128, cents: i128) -> i128 {
    cents
        .checked_mul(10_000_000_000_000_000_000)
        .expect("overflow")
        / price
}

fn load(env: &Env, id: u64) -> Lock {
    env.storage()
        .persistent()
        .get(&Key::Lock(id))
        .expect("no such lock")
}

fn save(env: &Env, lock: &Lock) {
    let key = Key::Lock(lock.id);
    env.storage().persistent().set(&key, lock);
    env.storage()
        .persistent()
        .extend_ttl(&key, TOP_UP_BELOW, KEEP);
    env.storage().instance().extend_ttl(TOP_UP_BELOW, KEEP);
    // As Purse does: the deployer pays for the code's first 180 days, a write adds at most a week.
    env.deployer().extend_ttl_for_code_with_limits(
        env.current_contract_address(),
        KEEP,
        LEDGERS_PER_DAY,
        7 * LEDGERS_PER_DAY,
    );
}

#[cfg(test)]
mod test;
