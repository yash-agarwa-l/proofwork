# Seed fact check

Date: 2026-12-07

## Scope

Startups, founders and their cited facts: name, one-liner, description, stage, city, founded year, recent signal and its date; founder name, role, education, prior companies and communities; startup tech tags and dependencies. Domains are not checked, because they are never cited.

## Method

- First pass: 407 facts across the rows present then. Second pass: all 37 startups and 68 founders, 564 facts including tech tags and dependencies. Third pass: the 37 descriptions.
- Each distinct cited page was fetched once with a 20 second timeout, about one request per second per site. No LinkedIn or X pages were used. 88 pages were fetched; all returned a successful response.
- Every fact was matched against its cited page, allowing for obvious variants such as IIT Bombay / Indian Institute of Technology Bombay and ex-MSFT / Microsoft.
- Founder education and employers were read in each founder's own bio block, so a co-founder's or investor's history was not credited to the founder.
- Signals were read against the article or launch page, with the publish date. Cities and founded years were read from the cited page.
- Swish (justswish.in) facts cited to TechCrunch were checked against the TechCrunch article body itself: the Series B round and the co-founder and CEO title. That page is about 234 KB, and its text was read. The roughly 1.4 KB page in the earlier fetch was h2loop.ai.
- Tech tags and dependencies were checked against the cited job post, organisation repository page or dependency file. A stack item named only as a bonus would count as unsupported; none was found.
- Descriptions were checked clause by clause against the cited page, including numbers, customers and "first" or "only" claims. Unsupported clauses were deleted and the supported rest kept. A description with nothing supported was cleared with its source row.
- Values with no source row, and rows whose page does not say the value, were removed.

## Totals per verdict

| Pass | Facts checked | Supported | Unsupported | Unreachable |
|---|---|---|---|---|
| First pass | 407 | 406 | 1 | 0 |
| Second pass, before removal | 564 | 563 | 1 | 0 |
| Third pass: descriptions | 37 | 26 as written, 10 after trimming | 1 cleared | 0 |
| Final data | 599 | 599 | 0 | 0 |

The first-pass unsupported fact (Reo.Dev city) is now supported by a changed source, see below. Final data counts the 563 second-pass facts that remain plus the 36 descriptions that are kept, trimmed or not.

## Removed or changed

| Entity | Field | Value | Reason | Action |
|---|---|---|---|---|
| LatentForce | one_liner | Agentic AI for enterprise code migration | The cited homepage describes on-prem AI for software engineering and does not use "agentic" or "code migration". | Value and source row removed. |
| LatentForce | description | Agentic AI platform for enterprise code migrations ... | Same unsupported claim as the one-liner. | Cleared; source row removed. |
| Bolna | description | "Open-source core repo." | Not on the cited page. | Clause removed. |
| Adalat AI | description | "speech-to-text for recording court proceedings" | Not on the cited page. | Clause removed. |
| SuperKalam | description | "runs on WhatsApp and a desktop app" | Not on the cited page. | Clause removed. |
| Reclaim Protocol | description | "with SDKs for web and mobile" | Not on the cited page. | Clause removed. |
| Runable | description | "founded in 2025 and based in Bengaluru" | Not on the cited homepage. The facts are supported by a YourStory article, not by the cited source. | Clause removed. |
| Swish | description | "automating kitchen operations"; "delivery network" reworded to "deliveries" | Not on the cited page. | Clause removed; wording matches the page. |
| Appsmith | description | "a fully remote team" | Not on the cited homepage. | Clause removed. |
| H2LooP | description | knowledge graph, verification layer, small language models, on-premises | Not on the cited homepage. The homepage describes domain-specific AI coding models aligned with MISRA, AUTOSAR and ISO 26262. | Rewritten to those claims. |
| Sarvam AI | description | "built and deployed in India" | Not on the cited page. | Changed to "built for India's languages", which the page says. |
| Soket AI | description | "open foundation models" | The cited homepage says frontier AI research lab and open weights, not foundation models. | Changed to "frontier AI research lab building open-weight models". |
| Clueso founder (Akash Anand) | prior_companies | Desklamp | The YC page credits Desklamp to the other co-founder. | Already absent from founders and sources; confirmed. |
| Reo.Dev | city | Bengaluru | The first-pass source (homepage) gives no location. | Source changed to a YourStory article that calls it Bengaluru-headquartered. Supported. |
| H2LooP | city | Bengaluru | Source changed to a BusinessToday article. | Supported ("Bengaluru-based"). |
| Infinity | stage | pre_seed | Supported in the first pass. | Gone from the data before the second pass; reason not recorded in this check. |
| SuperKalam | stage | seed | Supported in the first pass, but its source is a 2024 article. | Gone from the data before the second pass; reason not recorded in this check. |

## Notes (supported, but check before quoting)

- LatentForce's Built In article supports the claim and could be cited for the one-liner, if it is needed again.
- H2LooP's recent_signal_date is the article's publish date (2026-04-07); the body says the round was announced on March 7.
- Bolna's recent_signal_date matches the TechCrunch URL (2026-01-20); the page's structured data says 2026-01-21 UTC.
- Clueso's Desklamp history: the SiliconANGLE article ties it to the CEO, and the YC page ties it to the other co-founder. Only the article is cited.
- Several one-liners and descriptions are paraphrases of the cited page, including Soket, Runable, Appsmith and Landeed. Each keeps the page's substance.
- Ressl AI's prior company "Microsoft" is supported by the page's "ex-MSFT".
- Some founder role labels (CEO, CTO) are supported by bio text where the YC label reads only "Founder".

## Consistency check (final data)

Files parse; 37 startups and 68 founders; domains unique; stage and sector values valid; no orphan founders or fact_sources keys; no empty source_urls; 21 startups have tech tags.
