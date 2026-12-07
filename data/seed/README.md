# Seed file format

UTF-8 CSV with a header row, RFC 4180 quoting. Lists use `|` between items. Dates are `YYYY-MM-DD`. Booleans are `true` or `false`. Leave unknown values empty.

**startups.csv**
`name,domain,website,one_liner,description,sector,stage,city,remote_ok,team_size_band,founded_year,tech_tags,oss_dependencies,recent_signal,recent_signal_url,recent_signal_date,careers_url,github_org,why_i_want,source_urls`

- `domain`: lowercase, no `www.`; unique. Use the domain the company sends email from.
- `stage`: `pre_seed`, `seed`, `series_a` or `series_b_plus`
- `sector`: one of `devtools`, `ai`, `fintech`, `healthtech`, `saas`, `consumer`, `logistics`, `climate`, `edtech`, `security`, `data`, `robotics`
- `why_i_want`: a draft reason based on the product, for the candidate to rewrite

**founders.csv**
`startup_domain,full_name,first_name,last_name,role,linkedin_url,x_handle,education,prior_companies,communities,bio,public_writing_url,source_urls`

**fact_sources.csv**
`entity_type,entity_key,field,source_url`

- `entity_type`: `startup` or `founder`
- `entity_key`: the domain, or `domain#Full Name` for a founder
- `field`: a column name such as `stage`, or `education.0` for one item of a list
- A fact with no row here is never shown or used in an email.
