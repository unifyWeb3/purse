//! What Clasp uses of the Purse contract. The types are copied from `contracts/purse/src/lib.rs`; a test
//! runs against the real contract, so a difference can't go unnoticed.
use soroban_sdk::{contractclient, contracttype, Address, BytesN, Env, String, Vec};

#[contractclient(name = "PurseClient")]
#[allow(dead_code)]
pub trait Purse {
    fn create_run(env: Env, organizer: Address, name: String, entries: Vec<NewEntry>) -> u64;
    fn pay_run(env: Env, run_id: u64, entry_indices: Vec<u32>) -> PayOutcome;
    fn reclaim(env: Env, run_id: u64, entry_index: u32) -> i128;
    fn get_rate(env: Env) -> RateQuote;
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum EntryDestination {
    Wallet(Address),
    Muxed(Address, u64),
    Claim(BytesN<32>),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum EntryStatus {
    Pending,
    Paid,
    Held,
    Claimed,
    Reclaimed,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct NewEntry {
    pub label: String,
    pub usd_cents: i128,
    pub destination: EntryDestination,
    pub deadline: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum RefusalReason {
    ReflectorUnavailable,
    RedstoneUnavailable,
    ReflectorFuture,
    RedstoneFuture,
    ReflectorStale,
    RedstoneStale,
    Divergent,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Refusal {
    pub reason: RefusalReason,
    pub reflector_price: i128,
    pub redstone_price: i128,
    pub reflector_ts: u64,
    pub redstone_ts: u64,
    pub reflector_max_age: u64,
    pub redstone_max_age: u64,
    pub max_divergence_bps: u32,
    pub divergence_bps: u32,
    pub observed_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RateProof {
    pub reflector: Address,
    pub redstone: Address,
    pub reflector_price: i128,
    pub redstone_price: i128,
    pub reflector_ts: u64,
    pub redstone_ts: u64,
    pub median_price: i128,
    pub divergence_bps: u32,
    pub reflector_max_age: u64,
    pub redstone_max_age: u64,
    pub max_divergence_bps: u32,
    pub observed_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PayoutProof {
    pub entry_index: u32,
    pub usd_cents: i128,
    pub stroops: i128,
    pub status: EntryStatus,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Receipt {
    pub rate: RateProof,
    pub payouts: Vec<PayoutProof>,
    pub paid_usd_cents: i128,
    pub paid_stroops: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
#[allow(clippy::large_enum_variant)]
pub enum PayOutcome {
    Paid(Receipt),
    Refused(Refusal),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum RateQuote {
    Fresh(RateProof),
    Refused(Refusal),
}
