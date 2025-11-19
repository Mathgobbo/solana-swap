pub mod constants;
pub mod error;
pub mod instructions;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("65GyMgahojgnj2WAAQ6rgnFvUun95Vo1L18RKrp9DwLQ");

/// Anchor entrypoint for the swap program; instruction modules live under `instructions`.
#[program]
pub mod swap {
    use super::*;

    /// Transfers the maker's offered tokens into an escrow vault and records the offer metadata.
    pub fn make_offer(
        context: Context<MakeOffer>,
        id: u64,
        token_a_offered_amount: u64,
        token_b_wanted_amount: u64,
    ) -> Result<()> {
        // Move the maker's token A deposit into the PDA-owned vault.
        instructions::make_offer::send_offered_tokens_to_vault(&context, token_a_offered_amount)?;
        // Persist the PDA account that describes the offer terms.
        instructions::make_offer::save_offer(context, id, token_b_wanted_amount)?;
        Ok(())
    }

    /// Lets a taker fulfill an offer, paying the maker and withdrawing the escrowed funds.
    pub fn take_offer(context: Context<TakeOffer>) -> Result<()> {
        // Collect the token B payment from the taker and send it to the maker.
        instructions::take_offer::send_wanted_tokens_to_maker(&context);
        // Release the escrowed token A back to the taker and close the vault.
        instructions::take_offer::withdraw_and_close_vault(context);
        Ok(())
    }
}
