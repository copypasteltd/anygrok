# Immutable source candidate and independent reconstruction evidence

[简体中文](<README.md>) · [Status](<status.json>) · [Executed steps](<clean-rebuild.json>) · [Attempts](<attempts.json>) · [Usage](<../../guides/source-reconstruction.en.md>)

## Fixed candidate

- Source commit: bca938d9d3fff5ab31ed148d5ba65f2a626fe772.
- Filename: AnyGrok-source-v0.5.0-candidate-20261203-bca938d.zip.
- Size:25,729,021 bytes.
- SHA-256:610afd2730cf1273592a786a8592d1bc55becb273a28e02a9fc057b8de82d724.
- Exact members:2449 source files plus one embedded manifest,2450 entries.
- The [source manifest](<archive-manifest.json>) and [archive validation](<archive-validation.json>) retain per-file hashes, CRC, exact members and static declaration inventory.

The164 test files and1830 AST declaration calls are static counts, not passed cases. Group/helper calls are excluded; parameterized/generated expansion is not inferred. Static archive verification runs the extracted script using an explicitly supplied external TypeScript5.9.3 parser. Actual independent builds use a separate new directory and its own installed dependencies.

## Actual independent reconstruction

Executed2026-12-03 08:55:08–09:04:28 Asia/Taipei on native Windows/Node24.21.0/Python3. All13 steps exited0:

1. External exact-member/path/CRC/hash verification and fresh extraction.
2. Official npm download and pinned SRI verification of pnpm10.34.9.
3. Frozen-lockfile/ignore-scripts installation with a new dependency store and copy import.
4. Manifest and494-package lock validation.
5. Extracted-source verifier using its newly installed parser.
6. Full service TypeScript build.
7. Public-site Vite build.
8. APP Vite build.
9. Independent Admin Vite build.
10. Source in-memory smoke.
11. Compiled in-memory smoke with actual production export conditions.
12. Frontend bundle scan for the random synthetic build marker and raw/base64/hex/URL-encoded variants.
13. All13 archive regression cases passed inside the extracted directory.

The initial directory had no node_modules, .tools, dist or generated client. Dependencies were independently installed. Database/native/payment/session variables, NODE_OPTIONS and NODE_PATH were excluded. Home, npm configuration and caches were isolated. Original package/lock hashes were rechecked after completion. No business database, native/payment/identity request or HTTP listener was used.

[Commands/logs](<clean-rebuild.json>) record real exits, durations, original log hashes and published log hashes. Public logs have machine paths normalized and secret content scrubbed; their hashes must not be confused with original-byte hashes.

## Retained failed attempts

-62d1b47 finished static verification and immutable file publication, then failed to print Unicode path JSON under the default Python console encoding. It is retained, not promoted as the final accepted candidate.
-1f3af5d independently installed and built everything and passed both smokes, then stopped because the runner omitted the required synthetic bundle canary. The checker was not weakened; a new source commit ran the complete corrected pipeline.
-The final bca938d candidate passed all13 steps. [Attempt history](<attempts.json>) preserves failures without converting them into PASS.

[Preservation evidence](<old-artifact-preservation.json>) rechecks10 previous ZIP/manifest/validation/pointer files. The old AnyGrok-source-v0.5.0.zip remains16,893,279 bytes with SHA-2561a39be6abfa821bd2321f570a1b83704c1b5a7ad8461cb8ca95661462af34986.

## Delivery and limits

The ZIP resides in the local root releases directory and is provided as a separate deliverable. GitHub branches contain the fixed source, guides and this evidence; ignored archives must never be replaced. Later evidence-only documentation commits are not falsely claimed to be inside this bca938d archive. Its sourceCommit is the version binding.

This establishes independent installation/build of the fixed source and only the listed synthetic smoke/archive regressions. It does not establish all product tests, real PostgreSQL migrations/roles/concurrency, Prisma generation, Redis faults, complete native capability, real identity/payment channels, backup/restore, Linux-target acceptance or legal/commercial/financial approval. Production remains HOLD.
