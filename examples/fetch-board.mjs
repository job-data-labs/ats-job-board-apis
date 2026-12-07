#!/usr/bin/env node
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const USER_AGENT = 'job-board-api-reference (+https://github.com/job-data-labs)';
const PAGE_DELAY = 1100;
const MAX_RETRY_DELAY = 30_000;

const text = (value) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() || null : null;
const array = (value) => Array.isArray(value) ? value : [];
const joined = (values, separator = ', ') => [...new Set(values.map(text).filter(Boolean))].join(separator) || null;
function encodedId(value) {
    if ((typeof value === 'string' && value.trim()) || Number.isSafeInteger(value)) return encodeURIComponent(value);
    return null;
}

function postingDate(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (typeof value === 'string') {
        if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
            const date = new Date(value);
            return Number.isFinite(+date) && date.toISOString().startsWith(value) ? value : null;
        }
        if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value)) return null;
        if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) value += 'Z';
    }
    const date = new Date(value);
    return Number.isFinite(+date) ? date.toISOString() : null;
}

function httpUrl(value, base) {
    if (!text(value)) return null;
    try {
        const url = new URL(value, base);
        return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
    } catch {
        return null;
    }
}

const host = (board, domain) => `https://${board.token}.${domain}`;
const bambooBase = (board) => `${host(board, 'bamboohr.com')}/careers`;
const dvinciBase = ({ token }) => {
    const [tenant, portal] = token.split('.');
    return `https://${tenant}.dvinci-hr.com${portal ? `/portal/${encodeURIComponent(portal)}` : ''}`;
};

function ripplingRows(payload) {
    if (!Array.isArray(payload)) return null;
    const postings = new Map();
    for (const job of payload) {
        const key = job.uuid || job.url;
        if (!key) continue;
        const entry = postings.get(key) || { ...job, locations: [] };
        entry.locations.push(job.workLocation?.label);
        postings.set(key, entry);
    }
    return [...postings.values()];
}

const SOURCES = {
    greenhouse: {
        endpoint: ({ token }) => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs`,
        entries: (data) => data?.jobs,
        fields: (job) => ({ company: job.company_name, title: job.title, location: job.location?.name,
            department: joined(array(job.departments).map((entry) => entry.name)), posted: job.first_published, url: job.absolute_url }),
    },
    lever: {
        pageSize: 100,
        endpoint: ({ token, region }, offset) => `https://api${region === 'eu' ? '.eu' : ''}.lever.co/v0/postings/${encodeURIComponent(token)}?mode=json&skip=${offset}&limit=100`,
        entries: (data) => data,
        fields: (job) => ({ title: job.text, location: job.categories?.location || joined(array(job.categories?.allLocations), ' | '),
            department: job.categories?.department, posted: job.createdAt, url: job.hostedUrl }),
    },
    ashby: {
        endpoint: ({ token }) => `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(token)}`,
        entries: (data) => data?.jobs,
        fields: (job) => job.isListed === false ? null : ({ title: job.title, location: job.location,
            department: job.department, posted: job.publishedAt, url: job.jobUrl }),
    },
    workable: {
        endpoint: ({ token }) => `https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(token)}`,
        entries: (data) => data?.jobs,
        fields: (job, data) => ({ company: data.name, title: job.title, department: job.department,
            location: joined([job.city, job.state, job.country]) ?? joined(array(job.locations).filter((place) => !place.hidden)
                .map((place) => joined([place.city, place.region, place.country])), ' | '),
            posted: job.published_on || job.created_at, url: job.shortlink || job.url }),
    },
    smartrecruiters: {
        pageSize: 100,
        endpoint: ({ token }, offset) => `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(token)}/postings?limit=100&offset=${offset}`,
        entries: (data) => data?.content,
        total: (data) => data.totalFound,
        fields: (job, _data, { token }) => ({ company: job.company?.name, title: job.name,
            department: job.department?.label || job.function?.label,
            location: job.location?.fullLocation?.replace(/,\s*,/g, ',') || joined([job.location?.city, job.location?.country?.toUpperCase()]),
            posted: job.releasedDate,
            url: encodedId(job.id) && `https://jobs.smartrecruiters.com/${encodeURIComponent(token)}/${encodedId(job.id)}` }),
    },
    recruitee: {
        endpoint: (board) => `${host(board, 'recruitee.com')}/api/offers/`,
        entries: (data) => data?.offers,
        fields: (job) => job.status && job.status !== 'published' ? null : ({ company: job.company_name, title: job.title,
            location: job.location || joined(array(job.locations).map((place) => joined([place.city, place.country])), ' | '),
            department: job.department, posted: job.published_at || job.created_at, url: job.careers_url }),
    },
    rippling: {
        endpoint: ({ token }) => `https://api.rippling.com/platform/api/ats/v1/board/${encodeURIComponent(token)}/jobs`,
        entries: ripplingRows,
        fields: (job) => ({ title: job.name, location: joined(job.locations, ' | '), department: job.department?.label, url: job.url }),
    },
    gem: {
        endpoint: ({ token }) => `https://api.gem.com/job_board/v0/${encodeURIComponent(token)}/job_posts/`,
        entries: (data) => data,
        fields: (job) => ({ title: job.title, location: job.location?.name || joined(array(job.offices).map((office) => office.location?.name || office.name), ' | '),
            department: joined(array(job.departments).map((entry) => entry.name)), posted: job.first_published_at || job.created_at, url: job.absolute_url }),
    },
    bamboohr: {
        endpoint: (board) => `${bambooBase(board)}/list`,
        entries: (data) => data?.result,
        fields: (job, _data, board) => ({ title: job.jobOpeningName, department: job.departmentLabel, posted: job.datePosted,
            location: joined([job.atsLocation?.city || job.location?.city, job.atsLocation?.state || job.atsLocation?.province || job.location?.state,
                job.atsLocation?.country || job.location?.addressCountry]),
            url: encodedId(job.id) && `${bambooBase(board)}/${encodedId(job.id)}` }),
    },
    breezy: {
        endpoint: (board) => `${host(board, 'breezy.hr')}/json`,
        entries: (data) => data,
        fields: (job, data, board) => {
            const places = array(job.locations);
            const primary = places.find((place) => place.primary) || places[0] || job.location;
            const base = host(board, 'breezy.hr');
            const link = httpUrl(job.url, base);
            const path = link && new URL(link).pathname;
            return { company: job.company?.name || data[0]?.company?.name, title: job.name,
                location: primary?.name || joined([primary?.state?.name, primary?.country?.name]), department: job.department,
                posted: job.published_date, url: path?.startsWith('/p/') && base + path };
        },
    },
    pinpoint: {
        endpoint: (board) => `${host(board, 'pinpointhq.com')}/postings.json`,
        entries: (data) => data?.data,
        fields: (job, _data, board) => ({ title: job.title, department: job.job?.department?.name,
            location: job.location?.name || joined([job.location?.city, job.location?.province]),
            url: httpUrl(job.url || job.path, host(board, 'pinpointhq.com')) }),
    },
    dvinci: {
        endpoint: (board) => `${dvinciBase(board)}/jobPublication/list.json?fields=small&maxCacheAge=300`,
        entries: (data) => data,
        fields: (row, _data, board) => {
            const job = row.jobOpening;
            return { company: job?.company?.name, title: row.position || row.pageTitle || job?.name, department: job?.department,
                location: job?.location || joined(array(job?.locations).map((place) => place.address?.city || place.name), ' | '),
                posted: row.startDate, url: httpUrl(row.jobPublicationURL, dvinciBase(board)) };
        },
    },
    softgarden: {
        endpoint: (board) => `${host(board, 'career.softgarden.de')}/jobs.feed.json`,
        entries: (data) => data?.['@type'] === 'DataFeed' ? data.dataFeedElement : null,
        fields: ({ item }, _data, board) => item?.['@type'] !== 'JobPosting' ? null : ({
            company: item.hiringOrganization?.name, title: item.title,
            location: joined([item.jobLocation].flat().map((place) => joined([place?.address?.addressLocality, place?.address?.addressRegion])), ' | '),
            posted: item.datePosted, url: httpUrl(item.url, host(board, 'career.softgarden.de')),
        }),
    },
    trakstar: {
        pageSize: 50,
        endpoint: ({ token }, offset) => `https://jsapi.recruiterbox.com/v1/openings?client_name=${encodeURIComponent(token)}&limit=50&offset=${offset}`,
        entries: (data) => data?.objects,
        total: (data) => data.meta?.total,
        fields: (job) => ({ company: job.client_name, title: job.title, department: typeof job.team === 'string' ? job.team : job.team?.name,
            location: joined([job.location?.city, job.location?.state, job.location?.country]), url: job.hosted_url }),
    },
};

const SUBDOMAIN_SUFFIX = { recruitee: '.recruitee.com', bamboohr: '.bamboohr.com', breezy: '.breezy.hr', pinpoint: '.pinpointhq.com',
    softgarden: '.career.softgarden.de', dvinci: '.dvinci-hr.com', trakstar: '.hire.trakstar.com' };
const HOSTS = {
    lever: ['jobs.lever.co', 'jobs.eu.lever.co'], ashby: ['jobs.ashbyhq.com'],
    workable: ['apply.workable.com'], smartrecruiters: ['jobs.smartrecruiters.com', 'careers.smartrecruiters.com'],
    rippling: ['ats.rippling.com'], gem: ['jobs.gem.com'],
};
const DNS_LABEL = /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i;

function fromHostedUrl(ats, url) {
    const name = url.hostname;
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (ats === 'greenhouse' && /^(?:job-)?boards(?:\.eu)?\.greenhouse\.io$/.test(name)) {
        return url.searchParams.get('for') || parts[0];
    }
    if (HOSTS[ats]?.includes(name)) {
        return ats === 'rippling' && /^[a-z]{2}-[A-Z]{2}$/.test(parts[0]) ? parts[1] : parts[0];
    }
    const suffix = ats === 'trakstar' && name.endsWith('.recruiterbox.com') ? '.recruiterbox.com' : SUBDOMAIN_SUFFIX[ats];
    if (!suffix || !name.endsWith(suffix)) return null;
    const tenant = name.slice(0, -suffix.length);
    if (!DNS_LABEL.test(tenant)) return null;
    if (ats !== 'dvinci') return tenant;
    let portal = url.searchParams.get('portal');
    if (['p', 'portal'].includes(parts[0])) portal = parts[1];
    if (/^[a-z]{2}$/i.test(parts[0]) && parts[1] === 'p') portal = parts[2];
    return portal ? `${tenant}.${portal.toLowerCase()}` : tenant;
}

export function resolveBoard(ats, input) {
    if (!Object.hasOwn(SOURCES, ats)) throw new Error(`Choose an ATS from: ${Object.keys(SOURCES).join(', ')}`);
    let token = typeof input === 'string' ? input.trim() : '';
    let region = 'global';
    if (/^https?:\/\//i.test(token)) {
        const url = new URL(token);
        if (url.username || url.password || url.port) throw new Error('Use a public hosted board URL');
        token = fromHostedUrl(ats, url);
        if (ats === 'lever' && url.hostname === 'jobs.eu.lever.co') region = 'eu';
    }
    if (!token) throw new Error(`Use a ${ats} board token or hosted board URL`);
    const valid = ats === 'dvinci' ? /^[a-z\d][a-z\d-]{0,62}(?:\.[a-z\d_-]{1,100})?$/i.test(token) && !/\.intranet$/i.test(token)
        : SUBDOMAIN_SUFFIX[ats] ? DNS_LABEL.test(token) && token.toLowerCase() !== 'www'
            : /^[a-z\d][a-z\d_. -]{0,149}$/i.test(token);
    if (!valid || (ats === 'workable' && token.toLowerCase() === 'j')) throw new Error(`Use a ${ats} board token or hosted board URL`);
    if (SUBDOMAIN_SUFFIX[ats] || ats === 'smartrecruiters') token = token.toLowerCase();
    return { ats, token, region };
}

function getEntries(board, payload) {
    const entries = SOURCES[board.ats].entries(payload);
    if (!Array.isArray(entries)) throw new Error(`${board.ats} returned an unexpected listing shape`);
    return entries;
}

function mapRows(board, payload, entries) {
    const result = [];
    for (const entry of entries) {
        if (!entry || typeof entry !== 'object') continue;
        const fields = SOURCES[board.ats].fields(entry, payload, board);
        const title = text(fields?.title);
        const job_url = httpUrl(fields?.url);
        if (!title || !job_url) continue;
        result.push({ ats: board.ats, board: board.token, company: text(fields.company), title, location: text(fields.location),
            department: text(fields.department), posted_at: postingDate(fields.posted), job_url });
    }
    return result;
}

export function mapPage(board, payload) {
    return mapRows(board, payload, getEntries(board, payload));
}

function retryDelay(value, attempt, now) {
    const header = value?.trim();
    if (/^\d+$/.test(header)) return Math.max(PAGE_DELAY, Number(header) * 1000);
    const delay = Date.parse(header) - now();
    return Number.isFinite(delay) ? Math.max(PAGE_DELAY, delay) : PAGE_DELAY * 2 ** attempt;
}

async function getPage(url, request, pause, now) {
    for (let attempt = 0; ; attempt++) {
        const response = await request(url, {
            headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
            redirect: 'manual', signal: AbortSignal.timeout(20_000),
        });
        const challenged = response.headers.get('cf-mitigated') === 'challenge';
        const html = /^text\/html\b/i.test(response.headers.get('content-type') || '');
        if (response.ok && !challenged && !html) return response.json();
        await response.body?.cancel();
        if (challenged || response.status === 403) throw new Error(`Access stopped (HTTP ${response.status}, forbidden or challenge)`);
        if (response.status >= 300 && response.status < 400) throw new Error('Board redirected. Use its current public hosted board URL.');
        if (html) throw new Error(`Access stopped (HTTP ${response.status}, unexpected HTML)`);
        if (response.status !== 429 || attempt >= 2) throw new Error(`HTTP ${response.status}`);
        const wait = retryDelay(response.headers.get('retry-after'), attempt, now);
        if (wait > MAX_RETRY_DELAY) throw new Error('HTTP 429. Retry after the server cooldown.');
        await pause(wait);
    }
}

export async function* fetchBoard(ats, input, { request = fetch, pause = sleep, now = Date.now } = {}) {
    const board = resolveBoard(ats, input);
    const source = SOURCES[ats];
    const seen = new Set();
    for (let offset = 0; ;) {
        const payload = await getPage(source.endpoint(board, offset), request, pause, now);
        const entries = getEntries(board, payload);
        if (!source.pageSize) {
            yield* mapRows(board, payload, entries);
            return;
        }
        const total = source.total?.(payload);
        if (ats === 'trakstar' && (!Number.isSafeInteger(total) || payload.meta?.offset !== offset)) {
            throw new Error('Trakstar returned invalid pagination metadata');
        }
        if (!entries.length) {
            if (offset < total) throw new Error('Listing ended before the reported total');
            return;
        }
        const fresh = entries.filter((entry) => {
            const key = String(entry?.id ?? JSON.stringify(entry));
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
        if (!fresh.length) throw new Error('Listing repeated a page');
        yield* mapRows(board, payload, fresh);
        offset += entries.length;
        if (Number.isSafeInteger(total) ? offset >= total : entries.length < source.pageSize) return;
        await pause(PAGE_DELAY);
    }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    if (process.argv.length !== 4) {
        console.error('Usage: node examples/fetch-board.mjs <ats> <board-token-or-url>');
        process.exitCode = 2;
    } else {
        try {
            for await (const row of fetchBoard(process.argv[2].toLowerCase(), process.argv[3])) console.log(JSON.stringify(row));
        } catch (error) {
            console.error(error.message);
            process.exitCode = 1;
        }
    }
}
