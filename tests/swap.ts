import * as anchor from "@coral-xyz/anchor";
import { Program, AnchorProvider } from "@coral-xyz/anchor";
import { expect } from "chai";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createMint,
  getAccount,
  getAssociatedTokenAddressSync,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { Swap } from "../target/types/swap";

describe("swap", () => {
  const provider = AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.swap as Program<Swap>;
  const makerWallet = provider.wallet;
  const taker = Keypair.generate();

  const tokenADecimals = 0;
  const tokenBDecimals = 0;

  const tokenAOfferedAmount = new anchor.BN(5);
  const tokenBWantedAmount = new anchor.BN(3);
  const offerId = new anchor.BN(1);

  let tokenMintA: PublicKey;
  let tokenMintB: PublicKey;
  let makerTokenAccountA: PublicKey;
  let takerTokenAccountB: PublicKey;
  let makerTokenAccountB: PublicKey;
  let takerTokenAccountA: PublicKey;
  let offerPda: PublicKey;
  let vaultAta: PublicKey;

  before(async function () {
    this.timeout(30_000);

    const connection = provider.connection;
    const payer = (makerWallet as anchor.Wallet).payer;

    // Fund the taker so they can cover transaction fees.
    const airdropSig = await connection.requestAirdrop(
      taker.publicKey,
      2 * anchor.web3.LAMPORTS_PER_SOL
    );
    await connection.confirmTransaction(airdropSig, "confirmed");

    // Create fungible token mints for the escrowed and payment assets.
    tokenMintA = await createMint(
      connection,
      payer,
      makerWallet.publicKey,
      null,
      tokenADecimals
    );
    tokenMintB = await createMint(
      connection,
      payer,
      makerWallet.publicKey,
      null,
      tokenBDecimals
    );

    // Maker holds the initial token A supply that will be escrowed.
    const makerAtaA = await getOrCreateAssociatedTokenAccount(
      connection,
      payer,
      tokenMintA,
      makerWallet.publicKey
    );
    makerTokenAccountA = makerAtaA.address;

    // Taker holds the token B needed to fulfill the offer.
    const takerAtaB = await getOrCreateAssociatedTokenAccount(
      connection,
      payer,
      tokenMintB,
      taker.publicKey
    );
    takerTokenAccountB = takerAtaB.address;

    // Derive addresses used during escrow.
    [offerPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("offer"),
        makerWallet.publicKey.toBuffer(),
        offerId.toArrayLike(Buffer, "le", 8),
      ],
      program.programId
    );
    vaultAta = getAssociatedTokenAddressSync(
      tokenMintA,
      offerPda,
      true,
      TOKEN_PROGRAM_ID,
      ASSOCIATED_TOKEN_PROGRAM_ID
    );
    makerTokenAccountB = getAssociatedTokenAddressSync(
      tokenMintB,
      makerWallet.publicKey,
      false,
      TOKEN_PROGRAM_ID,
      ASSOCIATED_TOKEN_PROGRAM_ID
    );
    takerTokenAccountA = getAssociatedTokenAddressSync(
      tokenMintA,
      taker.publicKey,
      false,
      TOKEN_PROGRAM_ID,
      ASSOCIATED_TOKEN_PROGRAM_ID
    );

    // Seed balances for both participants.
    await mintTo(
      connection,
      payer,
      tokenMintA,
      makerTokenAccountA,
      makerWallet.publicKey,
      10
    );
    await mintTo(
      connection,
      payer,
      tokenMintB,
      takerTokenAccountB,
      makerWallet.publicKey,
      10
    );
  });

  it("escrows token A when an offer is created", async () => {
    await program.methods
      .makeOffer(offerId, tokenAOfferedAmount, tokenBWantedAmount)
      .accounts({
        maker: makerWallet.publicKey,
        tokenMintA,
        tokenMintB,
        makerTokenAccountA,
        offer: offerPda,
        vault: vaultAta,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      })
      .rpc();

    const offerAccount = await program.account.offer.fetch(offerPda);
    expect(offerAccount.maker.toBase58()).to.equal(
      makerWallet.publicKey.toBase58()
    );
    expect(offerAccount.tokenMintA.toBase58()).to.equal(
      tokenMintA.toBase58()
    );
    expect(offerAccount.tokenMintB.toBase58()).to.equal(
      tokenMintB.toBase58()
    );
    expect(offerAccount.tokenBWantedAmount.eq(tokenBWantedAmount)).to.be.true;

    const makerAtaAInfo = await getAccount(provider.connection, makerTokenAccountA);
    expect(Number(makerAtaAInfo.amount)).to.equal(
      10 - tokenAOfferedAmount.toNumber()
    );

    const vaultAtaInfo = await getAccount(provider.connection, vaultAta);
    expect(Number(vaultAtaInfo.amount)).to.equal(
      tokenAOfferedAmount.toNumber()
    );
  });

  it("rejects reusing an offer id while the PDA exists", async () => {
    try {
      await program.methods
        .makeOffer(offerId, tokenAOfferedAmount, tokenBWantedAmount)
        .accounts({
          maker: makerWallet.publicKey,
          tokenMintA,
          tokenMintB,
          makerTokenAccountA,
          offer: offerPda,
          vault: vaultAta,
          systemProgram: SystemProgram.programId,
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        })
        .rpc();
      expect.fail("second offer creation with same id should fail");
    } catch (error) {
      expect((error as Error).message).to.include("already in use");
    }
  });

  it("transfers payment and releases escrow when the offer is taken", async () => {
    await program.methods
      .takeOffer()
      .accounts({
        taker: taker.publicKey,
        maker: makerWallet.publicKey,
        tokenMintA,
        tokenMintB,
        takerTokenAccountA,
        takerTokenAccountB,
        makerTokenAccountB,
        offer: offerPda,
        vault: vaultAta,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      })
      .signers([taker])
      .rpc();

    const makerTokenBInfo = await getAccount(
      provider.connection,
      makerTokenAccountB
    );
    expect(Number(makerTokenBInfo.amount)).to.equal(
      tokenBWantedAmount.toNumber()
    );

    const takerTokenAInfo = await getAccount(
      provider.connection,
      takerTokenAccountA
    );
    expect(Number(takerTokenAInfo.amount)).to.equal(
      tokenAOfferedAmount.toNumber()
    );

    const takerTokenBInfo = await getAccount(
      provider.connection,
      takerTokenAccountB
    );
    expect(Number(takerTokenBInfo.amount)).to.equal(
      10 - tokenBWantedAmount.toNumber()
    );

    const vaultInfo = await provider.connection.getAccountInfo(vaultAta);
    expect(vaultInfo).to.be.null;

    const offerInfo = await provider.connection.getAccountInfo(offerPda);
    expect(offerInfo).to.be.null;
  });
});
