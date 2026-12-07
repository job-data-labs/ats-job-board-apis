# ATS job board APIs

Reference for reading public, unauthenticated job listings that employers publish through applicant tracking systems (ATSs). Each example reads one employer's hosted board. Listings and optional fields vary by employer, and some career-site feeds have no published API contract.

Oracle Recruiting Cloud is intentionally excluded because its listing API is labeled for internal use only.

## Contents

- [Run the examples](#run-the-examples)
- [Greenhouse](#greenhouse) · [Lever](#lever) · [Ashby](#ashby) · [Workable](#workable) · [SmartRecruiters](#smartrecruiters)
- [Recruitee](#recruitee) · [Personio](#personio) · [Rippling](#rippling) · [Gem](#gem) · [Workday](#workday)
- [BambooHR](#bamboohr) · [Teamtailor](#teamtailor) · [Breezy HR](#breezy-hr) · [JazzHR](#jazzhr) · [Jobvite](#jobvite)
- [Pinpoint](#pinpoint) · [Homerun](#homerun) · [d.vinci](#dvinci) · [Softgarden](#softgarden) · [Trakstar Hire](#trakstar-hire-recruiterbox)
- [Being polite](#being-polite) · [Common schema](#common-schema)

## Run the examples

Both scripts use the runtime's built-in libraries and print JSON Lines. Use a board token or paste its hosted careers URL with the scheme. Run the commands from this directory. Shell examples below use `curl` (`curl.exe` in Windows PowerShell).

```sh
node examples/fetch-board.mjs greenhouse stripe
node examples/fetch-board.mjs lever https://jobs.lever.co/spotify
python3 examples/fetch_board.py ashby openai
node --test
python3 -B -m unittest discover -s test
```

Node 18+ supports Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee, Rippling, Gem, BambooHR, Breezy HR, Pinpoint, d.vinci, Softgarden and Trakstar Hire. The Python 3.8+ example supports Greenhouse, Lever and Ashby. XML feeds and Workday are documented below. The tests use local fixtures.

## Greenhouse

**Board token.** The first path component on `boards.greenhouse.io` or `job-boards.greenhouse.io` is the token, such as `stripe`. Regional boards also use `.eu.greenhouse.io`. Embedded boards can specify the token with `?for=stripe`.

**Public reads.** `GET https://boards-api.greenhouse.io/v1/boards/{token}/jobs` returns `jobs[]` in a single response. `content=true` adds descriptions and can add department and office arrays. `GET /v1/boards/{token}/jobs/{id}` reads one public posting. `pay_transparency=true` requests available pay ranges on the full list or a detail read. A board label may be available at `GET /v1/boards/{token}`.

**Fields and limits.** Read `title`, `location.name`, `departments[].name`, `first_published` when present and `absolute_url`. `updated_at` is the modification time. Descriptions use `content`. `pay_input_ranges` may carry `min_cents`, `max_cents` and `currency_type`. Start with the light listing on large boards. [Greenhouse Job Board API](https://docs.greenhouse.io/job-board.html)

```sh
curl -fsS 'https://boards-api.greenhouse.io/v1/boards/stripe/jobs?content=true&pay_transparency=true'
```

## Lever

**Board token.** The first segment on `jobs.lever.co/{token}` or `jobs.eu.lever.co/{token}` identifies the board. Keep the European hostname when selecting the API region.

**Public reads.** `GET https://api.lever.co/v0/postings/{token}?mode=json` returns a JSON array. Use `api.eu.lever.co` for an EU board. Page with `skip=0&limit=100`, incrementing `skip` by the returned count until the response is short or empty. The individual posting path is `/v0/postings/{token}/{id}?mode=json`.

**Fields and limits.** `text` is the title. `categories` can contain `location`, `allLocations`, `department` and `team`. Use `createdAt` when supplied, `hostedUrl` for the job page and `applyUrl` for its application page. HTML can be in `description`, `lists[].content` and `additional`. A published `salaryRange` provides `min`, `max`, `currency` and `interval`. Bare tokens in the scripts select the global region. Use the hosted EU URL to select Europe. [Lever Postings API](https://hire.lever.co/developer/documentation)

```sh
curl -fsS 'https://api.lever.co/v0/postings/spotify?mode=json&skip=0&limit=1'
```

## Ashby

**Board token.** Take the first path component from `jobs.ashbyhq.com/{token}`, such as `openai`.

**Public reads.** `GET https://api.ashbyhq.com/posting-api/job-board/{token}` returns `jobs[]` in one response. Add `includeCompensation=true` to request published compensation. Exclude entries explicitly marked `isListed: false` from a public board listing.

**Fields and limits.** `title`, `location`, `secondaryLocations`, `department`, `team`, `publishedAt`, `jobUrl` and `applyUrl` are the main fields. Descriptions use `descriptionHtml` and `descriptionPlain`. Compensation can appear in `compensation.summaryComponents`, with salary components carrying amounts, currency and interval. The public response includes descriptions and can be large. [Ashby Job Postings API](https://developers.ashbyhq.com/docs/public-job-posting-api)

```sh
curl -fsS 'https://api.ashbyhq.com/posting-api/job-board/openai?includeCompensation=true'
```

## Workable

**Board token.** Read the account segment on `apply.workable.com/{account}`. For an individual posting URL at `apply.workable.com/j/{shortcode}`, find the employer's hosted board to get the account token.

**Public reads.** `GET https://apply.workable.com/api/v1/widget/accounts/{account}` returns `jobs[]` and can include the account `name`. `details=true` includes descriptions. The widget listing is read as a single response.

**Fields and limits.** Read `title`, `department`, `city`, `state`, `country` and published entries in `locations[]`. The date may be `published_on` or `created_at`. `shortlink` or `url` points to the job, and `application_url` may point to the application page. Salary may appear in `description`. The expanded payload is larger, and the shared host can rate-limit repeated account reads.

```sh
curl -fsS 'https://apply.workable.com/api/v1/widget/accounts/huggingface?details=true'
```

## SmartRecruiters

**Board token.** Take the first segment on `jobs.smartrecruiters.com/{company}` or `careers.smartrecruiters.com/{company}`. The examples normalize the company identifier to lowercase.

**Public reads.** `GET https://api.smartrecruiters.com/v1/companies/{company}/postings?limit=100&offset=0` returns `content[]` and `totalFound`. Advance `offset` by the count returned and stop at the total. `q` filters the listing on the server. A detail read appends `/{id}` to `/postings`.

**Fields and limits.** Use `name`, `company.name`, `location.fullLocation`, `department.label` or `function.label` and `releasedDate`. The public posting page is `https://jobs.smartrecruiters.com/{company}/{id}`. Details may supply `postingUrl`, `applyUrl` and `jobAd.sections`. Salary may appear in the description. Large boards require multiple pages. A filtered result reports the query's count. [SmartRecruiters Posting API endpoints](https://developers.smartrecruiters.com/docs/endpoints)

```sh
curl -fsS 'https://api.smartrecruiters.com/v1/companies/boschgroup/postings?limit=1&offset=0'
```

## Recruitee

**Board token.** The subdomain in `{tenant}.recruitee.com` is the token. For example, `bunq.recruitee.com` uses `bunq`.

**Public reads.** `GET https://{tenant}.recruitee.com/api/offers/` returns one `offers[]` listing. Use `status` to keep published offers when the field is present. Some former tenant hosts redirect to a current board.

**Fields and limits.** Use `title`, `company_name`, `location` or `locations[]`, `department`, `published_at` or `created_at`, `careers_url` and `careers_apply_url`. The feed can include `description`, `requirements`, and `salary` with `min`, `max`, `currency` and `period`. Keep the advertised careers URL when the feed uses a custom domain. [Recruitee API overview](https://support.recruitee.com/en/articles/1066282-api-documentation)

```sh
curl -fsS 'https://bunq.recruitee.com/api/offers/'
```

## Personio

**Board token.** Use the employer subdomain on `{tenant}.jobs.personio.de` or `{tenant}.jobs.personio.com`.

**Public reads.** `GET https://{tenant}.jobs.personio.de/xml?language=en` returns a `workzag-jobs` XML document with `position` elements, when the employer enables it. The language parameter selects feed text. The feed is read in one request.

**Fields and limits.** Read `name`, `subcompany`, `office`, `additionalOffices`, `department` and `createdAt`. A position page is `https://{tenant}.jobs.personio.de/job/{id}`. Descriptions are in `jobDescriptions` entries. Salary may be in that text, and `subcompany` can be blank. [Personio career page integration](https://developer.personio.de/docs/integration-of-open-positions)

```sh
curl -fsS 'https://1komma5grad.jobs.personio.de/xml?language=en'
```

## Rippling

**Board token.** Use the account in `ats.rippling.com/{token}/jobs`. A locale segment can come before the account, as in `/en-US/{token}/jobs`.

**Public reads.** `GET https://api.rippling.com/platform/api/ats/v1/board/{token}/jobs` returns an array. The same `uuid` may appear once per location. A detail GET appends `/{uuid}` to `/jobs`. The listing uses one response.

**Fields and limits.** The listing has `name`, `department.label`, `workLocation.label` and `url`. Merge location labels for the same posting. Details can supply `companyName`, `createdOn`, `description.role`, `description.company` and `payRangeDetails`. Pay ranges can vary by location and currency. Fetch details only where needed.

```sh
curl -fsS 'https://api.rippling.com/platform/api/ats/v1/board/rippling/jobs'
```

## Gem

**Board token.** Take the first path part on `jobs.gem.com/{token}`.

**Public reads.** `GET https://api.gem.com/job_board/v0/{token}/job_posts/` returns a JSON array in one response.

**Fields and limits.** Use `title`, `location.name` or `offices[]`, `departments[].name`, `first_published_at` or `created_at`, and `absolute_url`. `updated_at` describes a modification. Descriptions can be in `content` or `content_plain`. Salary may appear in the posting text. An employer label may be absent from the array.

```sh
curl -fsS 'https://api.gem.com/job_board/v0/gem/job_posts/'
```

## Workday

**Board token.** Keep the career-site host, tenant and site together. On `ocbc.wd102.myworkdayjobs.com/External`, the tenant is `ocbc` and the site is `External`. Some boards use `wdNN.myworkdaysite.com/recruiting/{tenant}/{site}`. A locale segment can precede the site.

**Public reads.** The careers page sends `POST https://{host}/wday/cxs/{tenant}/{site}/jobs` with JSON `appliedFacets`, `limit`, `offset` and `searchText`. It returns `total` and `jobPostings[]`. Use 20 per page, moving `offset` by 20 and stopping on an empty page or at the reported total. Large listings can be capped around 2,000 results for a query. `searchText` sets the career site's search term. A posting detail is a GET to the same CXS base with the listing's `externalPath` appended.

**Fields and limits.** The listing supplies `title`, `locationsText`, relative `postedOn` and `externalPath`. Details can supply `jobPostingInfo.startDate`, `externalUrl`, `location`, `additionalLocations` and `jobDescription`. Description text can include compensation. Department is often unavailable in the listing. Many tenants rate-limit or challenge automated clients. Honor `Retry-After` on ordinary rate limits and stop on access challenges or HTTP 403 responses.

```sh
curl -fsS 'https://ocbc.wd102.myworkdayjobs.com/wday/cxs/ocbc/External/jobs' \
  -H 'Content-Type: application/json' \
  --data '{"appliedFacets":{},"limit":20,"offset":0,"searchText":""}'
```

## BambooHR

**Board token.** Take the subdomain in `{tenant}.bamboohr.com/careers`, for example `ratehub`.

**Public reads.** `GET https://{tenant}.bamboohr.com/careers/list` returns `result[]` in one response. `GET /careers/company-info` can return the employer label. `GET /careers/{id}/detail` returns `result.jobOpening`; the public job page is `/careers/{id}`.

**Fields and limits.** The list supplies `jobOpeningName`, `departmentLabel` and location data under `atsLocation` or `location`. The detail can provide `datePosted`, `compensation` as text, and `description`. Check `jobOpeningStatus` when reading details because a posting may close after the list was returned.

```sh
curl -fsS 'https://ratehub.bamboohr.com/careers/list'
```

## Teamtailor

**Board token.** Use the tenant host from `{tenant}.teamtailor.com/jobs` or `{tenant}.na.teamtailor.com/jobs`, preserving the `.na` region where present.

**Public reads.** `GET https://{host}/jobs.rss?per_page=100&offset=0` returns RSS items. Advance `offset` by 100 and stop on a short page. A public JSON feed may also exist at `/jobs.json?per_page=100&page=1`, with `items[]`, `_jobposting` metadata and `next_url` indicating another page.

**Fields and limits.** RSS has `guid`, `title`, `link`, `pubDate`, `description` and can carry `tt:department`, `tt:role` and `tt:locations`. JSON metadata can supply structured `baseSalary` and employment type when published. Guard against repeated RSS pages, and allow for boards where the optional JSON feed is absent.

```sh
curl -fsS 'https://career.teamtailor.com/jobs.rss?per_page=1&offset=0'
```

## Breezy HR

**Board token.** Take the subdomain in `{tenant}.breezy.hr`. The example uses Breezy HR's `jobs` board.

**Public reads.** `GET https://{tenant}.breezy.hr/json` returns the posting array in one response. The public job page is the listing's `/p/…` path, which can be read as HTML for details.

**Fields and limits.** Use `name`, `company.name`, `department`, `location` or the primary item in `locations[]`, `published_date` and `url`. The listing can publish `salary` as text. A job page can carry `JobPosting` JSON-LD with `baseSalary` and a description. Some postings present the description in HTML, and some feeds advertise a vanity host for the public job page.

```sh
curl -fsS 'https://jobs.breezy.hr/json'
```

## JazzHR

**Board token.** The first label in `{tenant}.applytojob.com` identifies the board, such as `amsive`.

**Public reads.** `GET https://app.jazz.co/feeds/export/jobs/{tenant}` returns a `jobs` XML feed. Read it in one request and retain `job` elements whose `status` is `open`.

**Fields and limits.** Use `title`, `department`, `city`, `state`, `country` and `url`. The root may contain `company`. Description text comes from `description` and can include salary. The public listing mapping leaves the posting date unset. An employer can restrict which jobs appear in its public feed.

```sh
curl -fsS 'https://app.jazz.co/feeds/export/jobs/amsive'
```

## Jobvite

**Board token.** Use the employer slug on `jobs.jobvite.com/{slug}/jobs` or `jobs.jobvite.com/careers/{slug}`. The XML feed needs the public company ID rather than the slug. Read the hosted board page with GET and find `companyEId` in its markup. WebMD uses `q5FaVfwz`.

**Public reads.** `GET https://jobs.jobvite.com/CompanyJobs/Xml.aspx?c={companyEId}` returns a `result` XML document with `job` elements. The export is read as a single feed.

**Fields and limits.** Use `title`, `company`, `location`, `category`, `date` and `detail-url`. `apply-url` points to the application. Use `description` or `briefdescription` for posting text, which may contain salary. Parse `date` as month/day/year where provided in that format. The XML request relies on the public ID declared by the employer's page.

```sh
curl -fsS 'https://jobs.jobvite.com/CompanyJobs/Xml.aspx?c=q5FaVfwz'
```

## Pinpoint

**Board token.** The first label on `{tenant}.pinpointhq.com` identifies the board.

**Public reads.** `GET https://{tenant}.pinpointhq.com/postings.json` returns `data[]` in one response. The optional `/jobs.rss` feed supplies `pubDate`. Match its numeric `guid` suffix under `/jobs/` to `job.id` in the JSON entry.

**Fields and limits.** Use `title`, `job.department.name`, `location.name` or city and province, and `url` or `path`. Public compensation can appear in `compensation_minimum`, `compensation_maximum`, `compensation_currency` and `compensation_frequency` when `compensation_visible` is true. `description`, `key_responsibilities`, `skills_knowledge_expertise` and `benefits` can contain posting text. The JSON-only CLI leaves `posted_at` unset when it does not read RSS.

```sh
curl -fsS 'https://premierleague.pinpointhq.com/postings.json'
```

## Homerun

**Board token.** Take the tenant from `{tenant}.homerun.co`, for example `jobs` on `jobs.homerun.co`.

**Public reads.** `GET https://feed.homerun.co/{tenant}` returns a single Atom-style XML feed with `entry` elements. Read the `link` with `rel="alternate"` for the public job URL.

**Fields and limits.** Use `title`, `department/name`, `location/name` and `published`. `updated` is the modification time. The posting text is in `description` or `content`; `salary_indication` can hold compensation text. Optional values depend on the board's published feed.

```sh
curl -fsS 'https://feed.homerun.co/jobs'
```

## d.vinci

**Board token.** Use the tenant on `{tenant}.dvinci-hr.com`. If the site declares a public portal in `/p/{portal}`, `/portal/{portal}`, a localized `/de/p/{portal}` path or `?portal=…`, keep that portal. The Node example accepts `tenant.portal` or the hosted URL.

**Public reads.** `GET https://{tenant}.dvinci-hr.com/jobPublication/list.json?fields=small&maxCacheAge=300` returns a listing array. For a specific portal add `/portal/{portal}` before `/jobPublication`. Use `GET …/jobPublication/show/{id}.json` for details. The listing is read in one response.

**Fields and limits.** Use `position` or `pageTitle`, `jobOpening.company.name`, `jobOpening.location` or `jobOpening.locations[]`, `jobOpening.department`, `startDate`, `jobPublicationURL` and `applicationFormURL`. Compensation can be structured in `jobOpening.salary` or text in `jobOpening.salaryRange`. Details carry posting sections such as `introduction`, `tasks`, `profile` and `weOffer`. Keep the public portal scope and use those posting sections when you need text.

```sh
curl -fsS 'https://gmg.dvinci-hr.com/jobPublication/list.json?fields=small&maxCacheAge=300'
```

## Softgarden

**Board token.** Read the tenant subdomain in `{tenant}.career.softgarden.de/jobs/`.

**Public reads.** `GET https://{tenant}.career.softgarden.de/jobs.feed.json` returns a `DataFeed` with `dataFeedElement[]`. Use entries whose `item` type is `JobPosting`. The feed is read in one response.

**Fields and limits.** Use `item.title`, `item.hiringOrganization.name`, `item.jobLocation`, `item.datePosted` and `item.url`. Addresses can contain locality, region and country. `item.description` provides posting text, and `item.baseSalary` can contain structured compensation. A department may be absent. `dateModified` on a feed element describes an update.

```sh
curl -fsS 'https://lloyd.career.softgarden.de/jobs.feed.json'
```

## Trakstar Hire (Recruiterbox)

**Board token.** Use the subdomain from `{tenant}.hire.trakstar.com` or `{tenant}.recruiterbox.com`, such as `rideco`.

**Public reads.** `GET https://jsapi.recruiterbox.com/v1/openings?client_name={tenant}&limit=50&offset=0` returns `objects[]` and `meta.total`. Read pages sequentially, increasing `offset` by the number returned. Check `meta.offset` and stop when the total is reached.

**Fields and limits.** Use `title`, `client_name`, `location.city`, `location.state`, `location.country`, `team` or `team.name`, `hosted_url` and `description`. Salary may be in the description. The listing mapping leaves `posted_at` unset. An unknown tenant can return HTTP 400, and an early empty or repeated page can mean the scan is incomplete.

```sh
curl -fsS 'https://jsapi.recruiterbox.com/v1/openings?client_name=rideco&limit=1&offset=0'
```

## Being polite

- Keep at most one request in flight per host, space out requests and cache what you read. Use `ETag` or `Last-Modified` validators when a feed provides them.
- Give your client an honest user agent. On HTTP 429, honor `Retry-After` or use backoff when the server gives no interval. The examples wait at least 1.1 seconds between pages and retry ordinary 429s up to twice. A cooldown over 30 seconds is reported to the caller. A 403, access challenge or unexpected HTML ends the request.
- Use the current board URL if the employer has moved. Check the vendor's terms and the employer's conditions for access, caching and redistribution. Request details selectively and keep the employer's posting link with your records.

## Common schema

The clients project each listing to eight fields and skip entries without a title or an HTTP(S) job link. The employer name, department, location and date are `null` when the listing used by the client omits them. `board` is the source token, and `company` is the published employer label where available. Joined location labels use ` | ` when the source supplies multiple locations. Dates are ISO calendar dates for day-only fields or ISO UTC timestamps for timestamp fields.

| Column | Example source mappings |
| --- | --- |
| `ats`, `board` | Selected platform and token parsed from the input. |
| `company` | Greenhouse `company_name`, Workable account `name`, SmartRecruiters `company.name`, or the feed's equivalent. |
| `title` | Greenhouse and Ashby `title`, Lever `text`, SmartRecruiters and Rippling `name`. |
| `location` | Greenhouse `location.name`, Lever `categories.location`, Rippling `workLocation.label` grouped by `uuid`. |
| `department` | Greenhouse `departments[].name`, Lever `categories.department`, Ashby `department`. |
| `posted_at` | Greenhouse `first_published` when present, Lever `createdAt`, Ashby `publishedAt`. |
| `job_url` | Greenhouse `absolute_url`, Lever `hostedUrl`, Ashby `jobUrl`, or a public posting URL built from the board and posting ID. |

Descriptions and salary stay in the source endpoint responses. The examples emit the metadata schema above.

Using an AI assistant? [ats-jobs-mcp](https://github.com/job-data-labs/ats-jobs-mcp) wraps these endpoints as MCP tools. Looking for a specific employer? The [company hiring directory](https://job-data-labs.github.io/) shows which ATS each company uses and its public feed.

Need these normalized, deduplicated and refreshed daily? [ATS Job Scraper on Apify](https://apify.com/jobdatalabs/ats-job-scraper) · free snapshot: [jobdatalabs/ats-job-postings](https://huggingface.co/datasets/jobdatalabs/ats-job-postings)
