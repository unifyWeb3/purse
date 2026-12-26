#![no_std]

#[cfg(test)]
extern crate std;

use soroban_sdk::{
    contract, contractevent, contractimpl, contracttype, token, vec, Address, Bytes, BytesN, Env,
    Error, IntoVal, MuxedAddress, String, Symbol, Vec, U256,
};

const REFLECTOR_MAX_AGE: u64 = 900;
const REDSTONE_MAX_AGE: u64 = 21_600;
const MAX_DIVERGENCE_BPS: u32 = 200;

const LEDGERS_PER_DAY: u32 = 17_280;

/// How long every write keeps the run it touched and this contract: 180 days, the most
/// the network allows. A new entry starts with only about 7 days.
const KEEP: u32 = 180 * LEDGERS_PER_DAY;

/// Top up at most once a day, so several writes in a row don't each pay for it.
const MIN_TOP_UP: u32 = LEDGERS_PER_DAY;

/// The code is large, so keeping it costs far more than keeping a run. The deployer pays
/// for the first 180 days; a write then adds at most this much, never the whole bill.
const MAX_CODE_TOP_UP: u32 = 7 * LEDGERS_PER_DAY;

/// Numerator for USD cents -> stroops conversion:
/// cents / 100 / (median / 1e14) * 1e7 = cents * 1e19 / median.
const STROOPS_NUMERATOR: i128 = 10_000_000_000_000_000_000;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub admin: Address,
    pub reflector: Address,
    pub redstone: Address,
    pub xlm_sac: Address,
    pub reflector_max_age: u64,
    pub redstone_max_age: u64,
    pub max_divergence_bps: u32,
    pub next_run_id: u64,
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
pub enum RunStatus {
    Created,
    Paid,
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
pub struct Entry {
    pub label: String,
    pub usd_cents: i128,
    pub destination: EntryDestination,
    pub deadline: u64,
    pub status: EntryStatus,
    pub stroops: i128,
    pub claimed_at: u64,
    pub claim_to: Option<Address>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Run {
    pub id: u64,
    pub organizer: Address,
    pub name: String,
    pub created_at: u64,
    pub total_usd_cents: i128,
    pub status: RunStatus,
    pub entries: Vec<Entry>,
    pub receipt: Vec<Receipt>, // empty until the first payment, then one Receipt per successful pay_run round (Option<Receipt> is not XDR-convertible in sdk 30.1 testutils)
    pub refusals: Vec<Refusal>,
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

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Config,
    Run(u64),
}

/// Mirrors the Reflector SEP-40 `Asset` enum for dynamic cross-contract calls.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum ReflectorAsset {
    Stellar(Address),
    Other(Symbol),
}

/// Mirrors the Reflector SEP-40 `PriceData` struct.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ReflectorPriceData {
    pub price: i128,
    pub timestamp: u64,
}

/// Mirrors the RedStone multi-feed adapter `PriceData` struct (U256, 8 dp, ms).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RedstonePriceData {
    pub package_timestamp: u64,
    pub price: U256,
    pub write_timestamp: u64,
}

#[contractevent(topics = ["created"], data_format = "vec")]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CreatedEvent {
    #[topic]
    pub id: u64,
    pub organizer: Address,
    pub name: String,
    pub total_usd_cents: i128,
    pub entry_count: u32,
}

#[contractevent(topics = ["refused"], data_format = "single-value")]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RefusedEvent {
    #[topic]
    pub run_id: u64,
    pub refusal: Refusal,
}

#[contractevent(topics = ["receipt"], data_format = "single-value")]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ReceiptEvent {
    #[topic]
    pub run_id: u64,
    pub receipt: Receipt,
}

#[contractevent(topics = ["destset"], data_format = "vec")]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DestSetEvent {
    #[topic]
    pub run_id: u64,
    #[topic]
    pub entry_index: u32,
    pub destination: EntryDestination,
    pub deadline: u64,
}

#[contractevent(topics = ["claimed"], data_format = "vec")]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ClaimedEvent {
    #[topic]
    pub run_id: u64,
    #[topic]
    pub entry_index: u32,
    pub destination: Address,
    pub stroops: i128,
}

#[contractevent(topics = ["reclaimed"], data_format = "vec")]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ReclaimedEvent {
    #[topic]
    pub run_id: u64,
    #[topic]
    pub entry_index: u32,
    pub organizer: Address,
    pub stroops: i128,
}

#[contractevent(topics = ["limits"], data_format = "vec")]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LimitsEvent {
    pub reflector_max_age: u64,
    pub redstone_max_age: u64,
    pub max_divergence_bps: u32,
}

#[contract]
pub struct Purse;

#[contractimpl]
impl Purse {
    /// `first_run_id` lets a replacement contract number its runs after the old one's, so
    /// a receipt link like `/r/4` never comes to mean a different run.
    pub fn __constructor(
        env: Env,
        admin: Address,
        reflector: Address,
        redstone: Address,
        xlm_sac: Address,
        first_run_id: u64,
    ) {
        assert!(first_run_id > 0, "first run id must be positive");
        let config = Config {
            admin,
            reflector,
            redstone,
            xlm_sac,
            reflector_max_age: REFLECTOR_MAX_AGE,
            redstone_max_age: REDSTONE_MAX_AGE,
            max_divergence_bps: MAX_DIVERGENCE_BPS,
            next_run_id: first_run_id,
        };
        save_config(&env, &config);
    }

    pub fn create_run(env: Env, organizer: Address, name: String, entries: Vec<NewEntry>) -> u64 {
        organizer.require_auth();
        let now = env.ledger().timestamp();
        assert!(!name.is_empty(), "name required");
        assert!(!entries.is_empty(), "entries required");

        let mut total_usd_cents: i128 = 0;
        let mut run_entries: Vec<Entry> = Vec::new(&env);
        for i in 0..entries.len() {
            let new_entry = entries.get(i).expect("entry");
            assert!(!new_entry.label.is_empty(), "label required");
            assert!(new_entry.usd_cents > 0, "amount must be positive");
            match &new_entry.destination {
                EntryDestination::Claim(_) => {
                    assert!(new_entry.deadline > now, "claim deadline must be future");
                }
                EntryDestination::Wallet(_) => {
                    assert!(new_entry.deadline == 0, "wallet deadline must be zero");
                }
                EntryDestination::Muxed(base, id) => {
                    assert!(new_entry.deadline == 0, "wallet deadline must be zero");
                    muxed_address(&env, base, *id);
                }
            }
            total_usd_cents = total_usd_cents
                .checked_add(new_entry.usd_cents)
                .expect("total overflow");
            run_entries.push_back(Entry {
                label: new_entry.label,
                usd_cents: new_entry.usd_cents,
                destination: new_entry.destination,
                deadline: new_entry.deadline,
                status: EntryStatus::Pending,
                stroops: 0,
                claimed_at: 0,
                claim_to: None,
            });
        }

        let mut config = load_config(&env);
        let id = config.next_run_id;
        config.next_run_id = config.next_run_id.checked_add(1).expect("run id overflow");
        save_config(&env, &config);

        let run = Run {
            id,
            organizer: organizer.clone(),
            name: name.clone(),
            created_at: now,
            total_usd_cents,
            status: RunStatus::Created,
            entries: run_entries,
            receipt: Vec::new(&env),
            refusals: Vec::new(&env),
        };
        save_run(&env, &run);

        CreatedEvent {
            id,
            organizer,
            name,
            total_usd_cents,
            entry_count: entries.len(),
        }
        .publish(&env);
        id
    }

    pub fn pay_run(env: Env, run_id: u64, entry_indices: Vec<u32>) -> PayOutcome {
        let config = load_config(&env);
        let mut run = load_run(&env, run_id).expect("run not found");
        run.organizer.require_auth();
        // A run may be paid in several rounds: every selected entry must be Pending.
        assert!(!entry_indices.is_empty(), "indices required");

        for i in 0..entry_indices.len() {
            let idx = entry_indices.get(i).expect("index");
            for j in 0..i {
                assert!(
                    entry_indices.get(j).expect("index") != idx,
                    "duplicate index"
                );
            }
            let entry = run.entries.get(idx).expect("index out of range");
            assert!(entry.status == EntryStatus::Pending, "entry not pending");
        }

        let rate = match evaluate_rate(&env, &config) {
            Ok(rate) => rate,
            Err(refusal) => {
                run.refusals.push_back(refusal.clone());
                save_run(&env, &run);
                RefusedEvent {
                    run_id,
                    refusal: refusal.clone(),
                }
                .publish(&env);
                return PayOutcome::Refused(refusal);
            }
        };

        let mut total_stroops: i128 = 0;
        for i in 0..entry_indices.len() {
            let idx = entry_indices.get(i).expect("index");
            let entry = run.entries.get(idx).expect("entry");
            let stroops = usd_cents_to_stroops(entry.usd_cents, rate.median_price);
            total_stroops = total_stroops.checked_add(stroops).expect("total overflow");
        }

        let contract = env.current_contract_address();
        let token_client = token::Client::new(&env, &config.xlm_sac);
        token_client.transfer(&run.organizer, &contract, &total_stroops);

        let mut payouts: Vec<PayoutProof> = Vec::new(&env);
        let mut paid_usd_cents: i128 = 0;
        for i in 0..entry_indices.len() {
            let idx = entry_indices.get(i).expect("index");
            let mut entry = run.entries.get(idx).expect("entry");
            let stroops = usd_cents_to_stroops(entry.usd_cents, rate.median_price);
            entry.stroops = stroops;
            let status = match &entry.destination {
                EntryDestination::Wallet(address) => {
                    token_client.transfer(&contract, address, &stroops);
                    EntryStatus::Paid
                }
                EntryDestination::Muxed(base, id) => {
                    // Carry the id: it tells the receiving service whose money this is.
                    token_client.transfer(&contract, muxed_address(&env, base, *id), &stroops);
                    EntryStatus::Paid
                }
                EntryDestination::Claim(_) => EntryStatus::Held,
            };
            entry.status = status.clone();
            paid_usd_cents = paid_usd_cents
                .checked_add(entry.usd_cents)
                .expect("usd overflow");
            payouts.push_back(PayoutProof {
                entry_index: idx,
                usd_cents: entry.usd_cents,
                stroops,
                status: status.clone(),
            });
            run.entries.set(idx, entry);
        }

        let receipt = Receipt {
            rate,
            payouts,
            paid_usd_cents,
            paid_stroops: total_stroops,
        };
        run.status = RunStatus::Paid;
        run.receipt.push_back(receipt.clone());
        save_run(&env, &run);
        ReceiptEvent {
            run_id,
            receipt: receipt.clone(),
        }
        .publish(&env);
        PayOutcome::Paid(receipt)
    }

    /// Organizer fixes the destination of a still-Pending entry (e.g. a memo-blocked
    /// winner whose address was corrected). Same deadline rules as `create_run`.
    pub fn set_destination(
        env: Env,
        run_id: u64,
        entry_index: u32,
        destination: EntryDestination,
        deadline: u64,
    ) {
        let mut run = load_run(&env, run_id).expect("run not found");
        run.organizer.require_auth();
        let mut entry = run.entries.get(entry_index).expect("entry not found");
        assert!(entry.status == EntryStatus::Pending, "entry not pending");
        let now = env.ledger().timestamp();
        match &destination {
            EntryDestination::Claim(_) => {
                assert!(deadline > now, "claim deadline must be future");
            }
            EntryDestination::Wallet(_) => {
                assert!(deadline == 0, "wallet deadline must be zero");
            }
            EntryDestination::Muxed(base, id) => {
                assert!(deadline == 0, "wallet deadline must be zero");
                muxed_address(&env, base, *id);
            }
        }
        entry.destination = destination.clone();
        entry.deadline = deadline;
        run.entries.set(entry_index, entry);
        save_run(&env, &run);
        DestSetEvent {
            run_id,
            entry_index,
            destination,
            deadline,
        }
        .publish(&env);
    }

    pub fn claim(
        env: Env,
        run_id: u64,
        entry_index: u32,
        destination: Address,
        signature: BytesN<64>,
    ) -> i128 {
        let config = load_config(&env);
        let mut run = load_run(&env, run_id).expect("run not found");
        assert!(run.status == RunStatus::Paid, "run not paid");
        let mut entry = run.entries.get(entry_index).expect("entry not found");
        let public_key = match &entry.destination {
            EntryDestination::Claim(public_key) => public_key.clone(),
            _ => panic!("entry is not a claim"),
        };
        assert!(entry.status == EntryStatus::Held, "entry not held");
        destination.require_auth();
        let now = env.ledger().timestamp();
        assert!(now <= entry.deadline, "claim expired");
        let message = claim_message(&env, run_id, entry_index, &destination);
        env.crypto()
            .ed25519_verify(&public_key, &message, &signature);

        entry.status = EntryStatus::Claimed;
        entry.claimed_at = now;
        entry.claim_to = Some(destination.clone());
        let stroops = entry.stroops;
        run.entries.set(entry_index, entry);
        save_run(&env, &run);

        let contract = env.current_contract_address();
        token::Client::new(&env, &config.xlm_sac).transfer(&contract, &destination, &stroops);
        ClaimedEvent {
            run_id,
            entry_index,
            destination,
            stroops,
        }
        .publish(&env);
        stroops
    }

    pub fn reclaim(env: Env, run_id: u64, entry_index: u32) -> i128 {
        let config = load_config(&env);
        let mut run = load_run(&env, run_id).expect("run not found");
        run.organizer.require_auth();
        let mut entry = run.entries.get(entry_index).expect("entry not found");
        match &entry.destination {
            EntryDestination::Claim(_) => {}
            _ => panic!("entry is not a claim"),
        }
        assert!(entry.status == EntryStatus::Held, "entry not held");
        let now = env.ledger().timestamp();
        assert!(now > entry.deadline, "claim not expired");

        entry.status = EntryStatus::Reclaimed;
        let stroops = entry.stroops;
        let organizer = run.organizer.clone();
        run.entries.set(entry_index, entry);
        save_run(&env, &run);

        let contract = env.current_contract_address();
        token::Client::new(&env, &config.xlm_sac).transfer(&contract, &organizer, &stroops);
        ReclaimedEvent {
            run_id,
            entry_index,
            organizer,
            stroops,
        }
        .publish(&env);
        stroops
    }

    pub fn set_limits(
        env: Env,
        reflector_max_age: u64,
        redstone_max_age: u64,
        max_divergence_bps: u32,
    ) {
        let mut config = load_config(&env);
        config.admin.require_auth();
        assert!(reflector_max_age > 0, "reflector max age must be positive");
        assert!(redstone_max_age > 0, "redstone max age must be positive");
        assert!(max_divergence_bps <= 10_000, "divergence limit too high");
        config.reflector_max_age = reflector_max_age;
        config.redstone_max_age = redstone_max_age;
        config.max_divergence_bps = max_divergence_bps;
        save_config(&env, &config);
        LimitsEvent {
            reflector_max_age,
            redstone_max_age,
            max_divergence_bps,
        }
        .publish(&env);
    }

    pub fn get_config(env: Env) -> Config {
        load_config(&env)
    }

    pub fn get_run(env: Env, run_id: u64) -> Option<Run> {
        load_run(&env, run_id)
    }

    pub fn get_entry(env: Env, run_id: u64, entry_index: u32) -> Option<Entry> {
        load_run(&env, run_id).and_then(|run| run.entries.get(entry_index))
    }

    pub fn get_rate(env: Env) -> RateQuote {
        let config = load_config(&env);
        match evaluate_rate(&env, &config) {
            Ok(proof) => RateQuote::Fresh(proof),
            Err(refusal) => RateQuote::Refused(refusal),
        }
    }
}

fn load_config(env: &Env) -> Config {
    env.storage()
        .instance()
        .get(&DataKey::Config)
        .expect("config not initialized")
}

fn load_run(env: &Env, run_id: u64) -> Option<Run> {
    env.storage().persistent().get(&DataKey::Run(run_id))
}

// Every state change ends in one of these two, so this is where storage is kept alive.

fn save_config(env: &Env, config: &Config) {
    env.storage().instance().set(&DataKey::Config, config);
    keep_contract(env);
}

/// A run is one entry: its winners, payments, refusals and claims are all inside it.
fn save_run(env: &Env, run: &Run) {
    let key = DataKey::Run(run.id);
    env.storage().persistent().set(&key, run);
    env.storage()
        .persistent()
        .extend_ttl_with_limits(&key, KEEP, MIN_TOP_UP, KEEP);
    keep_contract(env);
}

fn keep_contract(env: &Env) {
    let this = env.current_contract_address();
    let deployer = env.deployer();
    deployer.extend_ttl_for_contract_instance_with_limits(this.clone(), KEEP, MIN_TOP_UP, KEEP);
    deployer.extend_ttl_for_code_with_limits(this, KEEP, MIN_TOP_UP, MAX_CODE_TOP_UP);
}

fn read_reflector(env: &Env, reflector: &Address) -> Option<(i128, u64)> {
    let asset = ReflectorAsset::Other(Symbol::new(env, "XLM"));
    let price_data = match env.try_invoke_contract::<Option<ReflectorPriceData>, Error>(
        reflector,
        &Symbol::new(env, "lastprice"),
        vec![env, asset.into_val(env)],
    ) {
        Ok(Ok(Some(data))) => data,
        _ => return None,
    };
    let decimals = match env.try_invoke_contract::<u32, Error>(
        reflector,
        &Symbol::new(env, "decimals"),
        Vec::new(env),
    ) {
        Ok(Ok(decimals)) => decimals,
        _ => return None,
    };
    if decimals != 14 || price_data.price <= 0 {
        return None;
    }
    Some((price_data.price, price_data.timestamp))
}

fn read_redstone(env: &Env, redstone: &Address) -> Option<(i128, u64)> {
    let feed = String::from_str(env, "XLM");
    let price_data = match env.try_invoke_contract::<RedstonePriceData, Error>(
        redstone,
        &Symbol::new(env, "read_price_data_for_feed"),
        vec![env, feed.into_val(env)],
    ) {
        Ok(Ok(data)) => data,
        _ => return None,
    };
    let price_u128 = price_data.price.to_u128()?;
    let price_i128 = i128::try_from(price_u128).ok()?;
    let price = price_i128.checked_mul(1_000_000)?;
    if price <= 0 {
        return None;
    }
    Some((price, price_data.package_timestamp / 1000))
}

struct Readings {
    reflector_price: i128,
    reflector_ts: u64,
    redstone_price: i128,
    redstone_ts: u64,
}

impl Readings {
    fn refusal(
        &self,
        config: &Config,
        reason: RefusalReason,
        divergence_bps: u32,
        observed_at: u64,
    ) -> Refusal {
        Refusal {
            reason,
            reflector_price: self.reflector_price,
            redstone_price: self.redstone_price,
            reflector_ts: self.reflector_ts,
            redstone_ts: self.redstone_ts,
            reflector_max_age: config.reflector_max_age,
            redstone_max_age: config.redstone_max_age,
            max_divergence_bps: config.max_divergence_bps,
            divergence_bps,
            observed_at,
        }
    }
}

fn evaluate_rate(env: &Env, config: &Config) -> Result<RateProof, Refusal> {
    let now = env.ledger().timestamp();
    let reflector = read_reflector(env, &config.reflector);
    let redstone = read_redstone(env, &config.redstone);
    let readings = Readings {
        reflector_price: reflector.map(|(price, _)| price).unwrap_or(0),
        reflector_ts: reflector.map(|(_, ts)| ts).unwrap_or(0),
        redstone_price: redstone.map(|(price, _)| price).unwrap_or(0),
        redstone_ts: redstone.map(|(_, ts)| ts).unwrap_or(0),
    };

    if reflector.is_none() {
        return Err(readings.refusal(config, RefusalReason::ReflectorUnavailable, 0, now));
    }
    if redstone.is_none() {
        return Err(readings.refusal(config, RefusalReason::RedstoneUnavailable, 0, now));
    }
    if readings.reflector_ts > now {
        let divergence = observed_divergence(readings.reflector_price, readings.redstone_price);
        return Err(readings.refusal(config, RefusalReason::ReflectorFuture, divergence, now));
    }
    if readings.redstone_ts > now {
        let divergence = observed_divergence(readings.reflector_price, readings.redstone_price);
        return Err(readings.refusal(config, RefusalReason::RedstoneFuture, divergence, now));
    }
    if now - readings.reflector_ts > config.reflector_max_age {
        let divergence = observed_divergence(readings.reflector_price, readings.redstone_price);
        return Err(readings.refusal(config, RefusalReason::ReflectorStale, divergence, now));
    }
    if now - readings.redstone_ts > config.redstone_max_age {
        let divergence = observed_divergence(readings.reflector_price, readings.redstone_price);
        return Err(readings.refusal(config, RefusalReason::RedstoneStale, divergence, now));
    }

    let median = match readings
        .reflector_price
        .checked_add(readings.redstone_price)
    {
        Some(sum) => sum / 2,
        None => 0,
    };
    if median <= 0 {
        return Err(readings.refusal(config, RefusalReason::Divergent, 0, now));
    }
    let diff = if readings.reflector_price >= readings.redstone_price {
        readings.reflector_price - readings.redstone_price
    } else {
        readings.redstone_price - readings.reflector_price
    };
    let divergence = divergence_bps(diff, median);
    if diff > divergence_limit(median, config.max_divergence_bps) {
        return Err(readings.refusal(config, RefusalReason::Divergent, divergence, now));
    }

    Ok(RateProof {
        reflector: config.reflector.clone(),
        redstone: config.redstone.clone(),
        reflector_price: readings.reflector_price,
        redstone_price: readings.redstone_price,
        reflector_ts: readings.reflector_ts,
        redstone_ts: readings.redstone_ts,
        median_price: median,
        divergence_bps: divergence,
        reflector_max_age: config.reflector_max_age,
        redstone_max_age: config.redstone_max_age,
        max_divergence_bps: config.max_divergence_bps,
        observed_at: now,
    })
}

/// floor(|p1 - p2| * 10_000 / median), 0 if median is unavailable.
pub(crate) fn divergence_bps(diff: i128, median: i128) -> u32 {
    if median <= 0 {
        return 0;
    }
    match diff.checked_mul(10_000) {
        Some(scaled) => {
            let value = scaled / median;
            u32::try_from(value).unwrap_or(u32::MAX)
        }
        None => u32::MAX,
    }
}

/// floor(median * max_bps / 10_000) without overflowing for large medians.
fn divergence_limit(median: i128, max_bps: u32) -> i128 {
    let bps = max_bps as i128;
    let whole = median / 10_000;
    let remainder = median % 10_000;
    let base = whole.checked_mul(bps).unwrap_or(i128::MAX);
    base.checked_add((remainder * bps) / 10_000)
        .unwrap_or(i128::MAX)
}

fn observed_divergence(reflector_price: i128, redstone_price: i128) -> u32 {
    let median = match reflector_price.checked_add(redstone_price) {
        Some(sum) => sum / 2,
        None => return 0,
    };
    if median <= 0 {
        return 0;
    }
    let diff = if reflector_price >= redstone_price {
        reflector_price - redstone_price
    } else {
        redstone_price - reflector_price
    };
    divergence_bps(diff, median)
}

/// floor(usd_cents * 10^19 / median_price_14dp); asserts a positive result.
pub(crate) fn usd_cents_to_stroops(usd_cents: i128, median_price: i128) -> i128 {
    assert!(usd_cents > 0, "amount must be positive");
    assert!(median_price > 0, "median must be positive");
    let numerator = usd_cents
        .checked_mul(STROOPS_NUMERATOR)
        .expect("amount overflow");
    let stroops = numerator / median_price;
    assert!(stroops > 0, "amount too small");
    stroops
}

/// `"purse-claim-v1" || run_id u64 BE || entry_index u32 BE || destination strkey UTF-8`.
pub(crate) fn claim_message(
    env: &Env,
    run_id: u64,
    entry_index: u32,
    destination: &Address,
) -> Bytes {
    let mut message = Bytes::new(env);
    message.extend_from_slice(b"purse-claim-v1");
    message.extend_from_slice(&run_id.to_be_bytes());
    message.extend_from_slice(&entry_index.to_be_bytes());
    let mut destination_bytes = [0u8; 56];
    destination
        .to_string()
        .copy_into_slice(&mut destination_bytes);
    message.extend_from_slice(&destination_bytes);
    message
}

const BASE32: &[u8; 32] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/// Rebuild the muxed address for `base` + `id`. The SDK only constructs one from
/// a strkey, so this re-encodes the base strkey (SEP-23): version || key || id BE
/// || CRC16 LE, in base32. The host re-validates the strkey, and the result must
/// round-trip to the same base and id, so a mistake here panics and pays nothing.
pub(crate) fn muxed_address(env: &Env, base: &Address, id: u64) -> MuxedAddress {
    let mut strkey = [0u8; 56];
    base.to_string().copy_into_slice(&mut strkey);
    let version: u8 = match strkey[0] {
        b'G' => 12 << 3, // M...
        b'C' => 22 << 3, // W...
        _ => panic!("unsupported muxed base"),
    };

    // 56 base32 characters -> 35 bytes: version, 32-byte key, checksum.
    let mut decoded = [0u8; 35];
    let (mut acc, mut bits, mut n) = (0u32, 0u32, 0usize);
    for c in strkey {
        let value = match c {
            b'A'..=b'Z' => c - b'A',
            b'2'..=b'7' => c - b'2' + 26,
            _ => panic!("bad strkey"),
        };
        acc = ((acc << 5) | u32::from(value)) & 0xffff;
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            decoded[n] = (acc >> bits) as u8;
            n += 1;
        }
    }

    let mut raw = [0u8; 43];
    raw[0] = version;
    raw[1..33].copy_from_slice(&decoded[1..33]);
    raw[33..41].copy_from_slice(&id.to_be_bytes());
    let mut crc = 0u16;
    for byte in &raw[..41] {
        crc ^= u16::from(*byte) << 8;
        for _ in 0..8 {
            crc = if crc & 0x8000 != 0 {
                (crc << 1) ^ 0x1021
            } else {
                crc << 1
            };
        }
    }
    raw[41..].copy_from_slice(&crc.to_le_bytes());

    // 43 bytes -> 69 base32 characters, no padding.
    let mut encoded = [0u8; 69];
    let (mut acc, mut bits, mut n) = (0u32, 0u32, 0usize);
    for byte in raw {
        acc = ((acc << 8) | u32::from(byte)) & 0xfff;
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            encoded[n] = BASE32[((acc >> bits) & 31) as usize];
            n += 1;
        }
    }
    encoded[n] = BASE32[((acc << (5 - bits)) & 31) as usize];

    let muxed = MuxedAddress::from_string_bytes(&Bytes::from_slice(env, &encoded));
    assert!(
        muxed.address() == *base && muxed.id() == Some(id),
        "muxed address mismatch"
    );
    muxed
}

#[cfg(test)]
mod test;
