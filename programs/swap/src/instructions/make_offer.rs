use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken, 
    token_interface::{Mint, TokenAccount, TokenInterface},
};
use crate::{ANCHOR_DISCRIMINATOR, Offer, transfer_tokens};

#[derive(Accounts)]
#[instruction(id: u64)]
/// Accounts required to let a maker register a new offer and escrow their deposit.
pub struct MakeOffer<'info> {
    #[account(mut)]
    /// Offer creator that seeds the PDA and pays transaction fees.
    pub maker: Signer<'info>,

    #[account(mint::token_program = token_program)]
    /// Mint of the token the maker is offering (escrowed in the vault).
    pub token_mint_a: InterfaceAccount<'info, Mint>,

    #[account(mint::token_program = token_program)]
    /// Mint of the token the maker expects from a taker.
    pub token_mint_b: InterfaceAccount<'info, Mint>,

    #[account(mut, associated_token::mint = token_mint_a, associated_token::authority = maker, associated_token::token_program = token_program )]
    /// Maker's source account supplying the escrowed token A.
    pub maker_token_account_a: InterfaceAccount<'info, TokenAccount>,

    #[account(
        init,
        payer = maker,
        space = ANCHOR_DISCRIMINATOR + Offer::INIT_SPACE,
        seeds = [b"offer", maker.key().as_ref(), id.to_le_bytes().as_ref()],
        bump
    )]
    /// PDA account that stores the offer metadata and signs for the vault.
    pub offer: Account<'info, Offer>,

    #[account(
        init, 
        payer = maker, 
        associated_token::mint = token_mint_a, 
        associated_token::authority = offer, 
        associated_token::token_program = token_program
    )]
    /// Escrow account where the maker's token A deposit is held.
    pub vault: InterfaceAccount<'info, TokenAccount>,

    pub system_program: Program<'info, System>,
    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>
}

/// Moves the offered token amount from the maker into the escrow vault.
pub fn send_offered_tokens_to_vault(context: &Context<MakeOffer>, token_a_offered_amount: u64) -> Result<()> {
    // Use the shared CPI helper so the vault receives the maker's deposit.
    transfer_tokens(
        &context.accounts.maker_token_account_a,
        &context.accounts.vault, &token_a_offered_amount, 
        &context.accounts.token_mint_a, 
        &context.accounts.maker, 
        &context.accounts.token_program);
    Ok(())
}
 

/// Records the offer data so takers know how much token B to pay.
 pub fn save_offer(context: Context<MakeOffer>, id: u64, token_b_wanted_amount: u64) -> Result<()> {
    context.accounts.offer.set_inner(Offer {
        id,
        maker: context.accounts.maker.key(),
        token_mint_a: context.accounts.token_mint_a.key(),
        token_mint_b: context.accounts.token_mint_b.key(),
        token_b_wanted_amount: token_b_wanted_amount,
        bump: context.bumps.offer
    });
    Ok(())
 }
