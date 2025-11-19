# Swap Program

Anchor-based escrow that lets a maker lock a token deposit (token A) in a vaulted PDA and define how much of another token (token B) they want in return. A taker can later fulfill the offer by paying token B and receiving the escrowed token A in a single, trust-minimized transaction.

## Repository Layout
- `programs/swap`: on-chain logic written with Anchor 0.32.
- `tests/swap.ts`: integration tests that spin up a local validator, mint dummy SPL tokens, and walk through the end-to-end swap flow.
- `migrations/`: Anchor deployment hooks (empty by default).
- `app/`: placeholder for an optional client UI.

## How the Program Works
### Make Offer
`make_offer(id, token_a_offered_amount, token_b_wanted_amount)`
- Derives an offer PDA using `["offer", maker, id]`.
- Transfers the maker’s token A deposit into an escrow ATA owned by the PDA.
- Stores the offer metadata (mints, token B price, bump) in the `Offer` account.
- The vault keeps custody of token A until someone takes the offer.

### Take Offer
`take_offer()`
- Debits the taker’s token B ATA and credits the maker’s token B ATA using a reusable CPI helper.
- Signs the vault withdrawal with the offer PDA seeds, sending the entire token A balance to the taker.
- Closes the now-empty vault and the `Offer` account, releasing rent back to the maker/taker.

### Offer Account Layout (`programs/swap/src/state/offer.rs`)
| Field | Description |
| --- | --- |
| `id: u64` | Maker-defined identifier scoped to their address. |
| `maker: Pubkey` | Offer creator and seed participant. |
| `token_mint_a: Pubkey` | Mint held in escrow (sent to taker). |
| `token_mint_b: Pubkey` | Mint expected from the taker. |
| `token_b_wanted_amount: u64` | How much token B the maker wants. |
| `bump: u8` | PDA bump used to authorize vault operations. |

## Prerequisites
- Rust toolchain with Anchor CLI `0.32.1` (see `Anchor.toml`).
- Solana CLI configured with a local validator or devnet.
- Node.js 18+, Yarn (or npm) for the TypeScript client tooling.

Install dependencies:
```bash
yarn install
```

## Build & Deployment
Compile the on-chain program:
```bash
anchor build
```

Deploy to the configured cluster (defaults to localnet):
```bash
anchor deploy
```

## Testing
Run the provided Mocha tests, which automatically spin up a validator, create SPL token mints, and exercise both instructions:
```bash
anchor test
# or
yarn test   # runs the ts-mocha command defined in Anchor.toml
```

The suite verifies:
- `make_offer` escrows the maker’s deposit and persists the `Offer` account.
- An existing offer cannot be overwritten with the same `(maker, id)` seeds.
- `take_offer` transfers token B to the maker, releases token A to the taker, and closes the vault and offer accounts.

## Using the Program From a Client
1. Derive the offer PDA so both vault (token A ATA) and `Offer` account addresses match the on-chain seeds.
2. Call `make_offer`, passing:
   - Maker signer, token A/B mints, maker’s token A ATA, derived offer PDA, and vault ATA.
3. When taking the offer, supply:
   - Taker signer, maker system account, both token mints, taker token A ATA (created if needed), taker token B ATA, maker token B ATA (created if needed), the `Offer` PDA, and its vault ATA.
4. Ensure the SPL Token program IDs you use on the client match the interface IDs in the program (`token_interface` is enabled).

## Troubleshooting Tips
- If `make_offer` fails with “already in use,” the `(maker, id)` pair already has an open offer; wait for it to be taken (or manually close it) before reusing that ID.
- When running tests on Apple Silicon, ensure the Solana validator and Anchor binaries target the same architecture to avoid linker errors.
- For devnet deployment, update `[programs.devnet]` in `Anchor.toml` and run `solana config set --url devnet` before `anchor deploy`.

## License
ISC (see `package.json`).
