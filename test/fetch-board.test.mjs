import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { fetchBoard, mapPage, resolveBoard } from '../examples/fetch-board.mjs';

const fixtures = JSON.parse(await readFile(new URL('./fixtures/boards.json', import.meta.url)));
const day = '2026-12-01';
const timestamp = day + 'T12:00:00.000Z';
const cases = {
    greenhouse: ['stripe', 'Stripe', 'Dublin', 'Engineering, Data', timestamp, 'https://job-boards.greenhouse.io/stripe/jobs/10'],
    lever: ['spotify', null, 'Stockholm', 'Engineering', timestamp, 'https://jobs.lever.co/spotify/p1'],
    ashby: ['openai', null, 'London', 'Engineering', timestamp, 'https://jobs.ashbyhq.com/openai/p1'],
    workable: ['huggingface', 'Hugging Face', 'Paris, France', 'Engineering', day, 'https://apply.workable.com/j/example/'],
    smartrecruiters: ['boschgroup', 'Bosch Group', 'Berlin, Germany', 'Engineering', timestamp, 'https://jobs.smartrecruiters.com/boschgroup/100'],
    recruitee: ['bunq', 'bunq', 'Amsterdam', 'Engineering', timestamp, 'https://bunq.recruitee.com/o/data-engineer'],
    rippling: ['rippling', null, 'New York | Seattle', 'Engineering', null, 'https://ats.rippling.com/rippling/jobs/p1'],
    gem: ['gem', null, 'New York', 'Engineering', timestamp, 'https://jobs.gem.com/gem/10'],
    bamboohr: ['ratehub', null, 'Toronto, Ontario, Canada', 'Engineering', null, 'https://ratehub.bamboohr.com/careers/10'],
    breezy: ['jobs', 'Breezy HR', 'Jacksonville', 'Engineering', timestamp, 'https://jobs.breezy.hr/p/data'],
    pinpoint: ['premierleague', null, 'London', 'Engineering', null, 'https://premierleague.pinpointhq.com/en/postings/data-engineer'],
    dvinci: ['gmg', 'GMG', 'Hamburg', 'Engineering', day, 'https://gmg.dvinci-hr.com/de/jobs/100'],
    softgarden: ['lloyd', 'Lloyd', 'Hamburg', null, day, 'https://lloyd.career.softgarden.de/jobs/100'],
    trakstar: ['rideco', 'rideco', 'Waterloo, Ontario, Canada', 'Engineering', null, 'https://rideco.hire.trakstar.com/jobs/10'],
};

for (const [ats, [board, company, location, department, posted_at, job_url]] of Object.entries(cases)) {
    test(`${ats} maps one posting into the common schema`, () => {
        assert.deepEqual(mapPage(resolveBoard(ats, board), fixtures[ats]), [{
            ats, board, company, title: 'Data Engineer', location, department, posted_at, job_url,
        }]);
    });
}

test('recognizes public board URLs, preserves Lever EU, and rejects unrelated origins', () => {
    assert.equal(resolveBoard('greenhouse', 'https://boards.greenhouse.io/embed/job_board?for=stripe').token, 'stripe');
    assert.equal(resolveBoard('lever', 'https://jobs.eu.lever.co/example/example-job').region, 'eu');
    assert.equal(resolveBoard('smartrecruiters', 'https://jobs.smartrecruiters.com/BoschGroup').token, 'boschgroup');
    assert.equal(resolveBoard('dvinci', 'https://gmg.dvinci-hr.com/de/p/careers/jobs').token, 'gmg.careers');
    assert.throws(() => resolveBoard('lever', 'https://jobs.lever.co.other.example/spotify'));
    const credentials = new URL('https://boards.greenhouse.io/stripe');
    credentials.username = 'user';
    assert.throws(() => resolveBoard('greenhouse', credentials.href));
    assert.throws(() => resolveBoard('workable', 'https://apply.workable.com/j/abc/'));
    assert.throws(() => resolveBoard('dvinci', 'gmg.intranet'));
    assert.throws(() => resolveBoard('recruitee', 'not-a-board.example'));
});

test('skips missing titles or links and keeps updated_at separate from publication', () => {
    const [posting] = fixtures.greenhouse.jobs;
    const rows = mapPage(resolveBoard('greenhouse', 'stripe'), { jobs: [
        { ...posting, first_published: null }, { ...posting, title: null }, { ...posting, absolute_url: 'javascript:void(0)' },
    ] });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].posted_at, null);
    assert.throws(() => mapPage(resolveBoard('greenhouse', 'stripe'), { unexpected: [] }), /listing/i);
});

const response = (page) => new Response(JSON.stringify(page), { headers: { 'Content-Type': 'application/json' } });
async function collect(rows) {
    const result = [];
    for await (const row of rows) result.push(row);
    return result;
}

test('walks the two offset conventions and Lever skip sequentially with pacing', async () => {
    for (const [ats, input, payloads, parameter, expectedOffset] of [
        ['lever', 'https://jobs.eu.lever.co/spotify', [
            Array.from({ length: 100 }, (_, i) => ({ ...fixtures.lever[0], id: 'p' + i, hostedUrl: `https://jobs.eu.lever.co/spotify/p${i}` })),
            [{ ...fixtures.lever[0], id: 'last', hostedUrl: 'https://jobs.eu.lever.co/spotify/last' }],
        ], 'skip', '100'],
        ['smartrecruiters', 'BoschGroup', [
            { ...fixtures.smartrecruiters, totalFound: 2 },
            { ...fixtures.smartrecruiters, totalFound: 2, offset: 1, content: [{ ...fixtures.smartrecruiters.content[0], id: '101' }] },
        ], 'offset', '1'],
        ['trakstar', 'rideco', [
            { ...fixtures.trakstar, meta: { offset: 0, total: 2 } },
            { ...fixtures.trakstar, meta: { offset: 1, total: 2 }, objects: [{ ...fixtures.trakstar.objects[0], id: 11 }] },
        ], 'offset', '1'],
    ]) {
        const requests = [];
        const pauses = [];
        const rows = await collect(fetchBoard(ats, input, {
            request: async (url) => { requests.push(new URL(url)); return response(payloads[requests.length - 1]); },
            pause: async (ms) => { pauses.push(ms); },
        }));
        assert.equal(rows.length, ats === 'lever' ? 101 : 2);
        assert.equal(requests.length, 2);
        assert.equal(requests[0].searchParams.get(parameter), '0');
        assert.equal(requests[1].searchParams.get(parameter), expectedOffset);
        if (ats === 'lever') assert.equal(requests[0].hostname, 'api.eu.lever.co');
        assert.deepEqual(pauses, [1100]);
    }
});

test('honors 429 Retry-After, and stops on access challenges or long cooldowns', async () => {
    const options = (first) => {
        let attempts = 0;
        const pauses = [];
        return { pauses, get attempts() { return attempts; },
            request: async () => ++attempts === 1 ? first : response(fixtures.ashby),
            pause: async (ms) => { pauses.push(ms); },
        };
    };
    const rateLimited = options(new Response(null, { status: 429, headers: { 'Retry-After': '3' } }));
    assert.equal((await collect(fetchBoard('ashby', 'openai', rateLimited))).length, 1);
    assert.deepEqual(rateLimited.pauses, [3000]);
    for (const first of [new Response(null, { status: 403 }), new Response(null, {
        status: 429, headers: { 'cf-mitigated': 'challenge' },
    }), new Response(null, { status: 429, headers: { 'Retry-After': '180' } })]) {
        const stopped = options(first);
        await assert.rejects(collect(fetchBoard('ashby', 'openai', stopped)), /403|challenge|retry after/i);
        assert.equal(stopped.attempts, 1);
        assert.deepEqual(stopped.pauses, []);
    }
});

test('stops when an offset endpoint repeats the same page', async () => {
    const page = { ...fixtures.smartrecruiters, totalFound: 10 };
    await assert.rejects(collect(fetchBoard('smartrecruiters', 'boschgroup', {
        request: async () => response(page), pause: async () => {},
    })), /repeated/i);
});
