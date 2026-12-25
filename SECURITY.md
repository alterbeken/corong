# Security

## Reporting a problem

Please do not open a public issue. Use **Report a vulnerability** on the Security tab of
this repository, which only the maintainer can read. Say what you did, what happened and
what you expected. A request that shows the problem helps more than a long description.

I work on this alone, so I cannot promise how fast an answer comes. Please give me time to
fix the problem before you write about it.

Try things on your own copy: `make demo` starts one with made-up data. Do not test
against an installation that someone else uses, and do not open data that is not yours.

## Versions

Only the newest version on `main` gets fixes.

## What is protected, and what is not

[docs/threat-model.md](docs/threat-model.md) lists the risks I thought about, what is done
about each one, with the test that proves it, and what is still open. Some of the open
points have to be closed before strangers can register on the internet. The most
important one is that nobody has to confirm their email address.

Related: [docs/authz.md](docs/authz.md) says which role may do what, and the decisions
behind sessions, limits, invites and exports are in [docs/adr](docs/adr).
