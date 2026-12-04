const { test } = require('node:test');
const assert = require('node:assert/strict');
const { formatName, parseProductFacts, parseDiscSectionsFromText, findReleaseFacts, readStructuredRelease, selectMedia } = require('../jpc-musicbrainz-importer.user.js');

const sample = `Strange Kind Of Women: Made In Germany I: Live auf CD
Label:
Ruf
Aufnahmejahr ca.:
2025
Artikelnummer:
12922508
UPC/EAN:
0710347134121
Erscheinungstermin:
4.12.2026
Tracklisting
Disk 1 von 1 (CD)
1 Purplebound
2 Highway Star
3 Perfect Strangers
4 Strange Kind Of Woman
5 Speed King
6 Never Before
7 Mistreated
8 Black Night
9 Into The Fire
Sicherheits- und Herstellerinformationen`;

test('JPC product facts: artist, title, barcode, label and date', () => {
    const p = parseProductFacts(sample, 'Strange Kind Of Women: Made In Germany I: Live auf CD');
    assert.deepEqual({artist:p.artist,title:p.title,barcode:p.barcode,label:p.label,year:p.year,month:p.month,day:p.day,format:p.format}, {
        artist:'Strange Kind Of Women', title:'Made In Germany I: Live', barcode:'0710347134121', label:'Ruf', year:2026,month:12,day:4,format:'CD'
    });
});

test('JPC sample: 9 tracks on one CD', () => {
    const discs = parseDiscSectionsFromText(sample, 'CD');
    assert.equal(discs.length, 1);
    assert.equal(discs[0].format, 'CD');
    assert.equal(discs[0].tracks.length, 9);
    assert.equal(discs[0].tracks[0].title, 'Purplebound');
    assert.equal(discs[0].tracks[8].title, 'Into The Fire');
});

test('multiple CD / DVD media are preserved in order', () => {
    const discs = parseDiscSectionsFromText('Disk 1 von 3 (CD)\n1 First\n2 Second\nDisk 2 von 3 (DVD)\n1 Movie\nDisk 3 von 3 (CD)\n1 Third', 'CD');
    assert.deepEqual(discs.map(d=>d.format), ['CD','DVD-Video','CD']);
    assert.deepEqual(discs.map(d=>d.tracks.length), [2,1,1]);
});

test('number and title on separate lines', () => {
    const discs = parseDiscSectionsFromText('Disk 1 von 1 (LP)\n1\nTrack One\n2\nTrack Two', '');
    assert.equal(discs[0].format, '12" Vinyl');
    assert.deepEqual(discs[0].tracks.map(t=>t.title), ['Track One','Track Two']);
});

test('unknown medium stays unknown instead of guessing', () => {
    assert.equal(formatName('unidentified'), '');
});

test('browser title with CD suffix and site branding', () => {
    const facts = parseProductFacts(sample, 'Strange Kind Of Women: Made In Germany I: Live (CD) – jpc');
    assert.equal(facts.artist, 'Strange Kind Of Women');
    assert.equal(facts.title, 'Made In Germany I: Live');
    assert.equal(facts.format, 'CD');
});

test('release metadata fallback when the first H1 is not the product heading', () => {
    const document = {
        title: 'Strange Kind Of Women: Made In Germany I: Live (CD) – jpc',
        querySelector: () => null,
        querySelectorAll: selector => selector === 'h1'
            ? [{ textContent: 'Willkommen bei jpc' }]
            : [{ textContent: 'Made In Germany I: Live' }],
    };
    const facts = findReleaseFacts(document, sample);
    assert.equal(facts.artist, 'Strange Kind Of Women');
    assert.equal(facts.title, 'Made In Germany I: Live');
    assert.equal(facts.barcode, '0710347134121');
});

test('Open Graph title can identify a product without any H1', () => {
    const document = {
        title: 'jpc',
        querySelector: selector => selector === 'meta[property="og:title"]'
            ? { getAttribute: () => 'Strange Kind Of Women: Made In Germany I: Live (CD)' }
            : null,
        querySelectorAll: () => [],
    };
    const facts = findReleaseFacts(document, sample);
    assert.equal(facts.artist, 'Strange Kind Of Women');
    assert.equal(facts.title, 'Made In Germany I: Live');
    assert.equal(facts.format, 'CD');
});

const structuredFixture = require('./fixtures/12922508.json');

function structuredDoc(...nodes) {
    return { querySelectorAll: selector => selector === 'script[type="application/ld+json"]'
        ? nodes.map(node => ({ textContent: typeof node === 'string' ? node : JSON.stringify(node) }))
        : [] };
}

test('actual JPC JSON-LD excerpt supplies the album and all nine tracks without headings', () => {
    const data = readStructuredRelease(structuredDoc('{invalid', structuredFixture), structuredFixture.subjectOf.url);
    assert.equal(data.title, 'Made In Germany I: Live');
    assert.deepEqual(data.artists, ['Strange Kind Of Women']);
    assert.equal(data.barcode, '0710347134121');
    assert.equal(data.format, 'CD');
    assert.deepEqual([data.year, data.month, data.day], [2026, 12, 4]);
    assert.deepEqual(data.tracks.map(track => track.title), structuredFixture.subjectOf.track.map(track => track.name));
    const { discs, warning } = selectMedia(data, [], 'Disk 1 von 1 (CD)', 'CD');
    assert.equal(discs.length, 1);
    assert.equal(discs[0].tracks.length, 9);
    assert.equal(warning, '');
});

test('wrong product variant is not imported', () => {
    assert.equal(readStructuredRelease(structuredDoc(structuredFixture), 'https://www.jpc.de/jpcng/poprock/detail/-/art/example/hnum/12922487'), null);
});

test('flat JSON-LD tracks do not replace multi-disc track boundaries', () => {
    const data = readStructuredRelease(structuredDoc(structuredFixture), structuredFixture.subjectOf.url);
    const domDiscs = [{ format: 'CD', tracks: data.tracks.slice(0, 4) }, { format: 'CD', tracks: data.tracks.slice(4) }];
    assert.deepEqual(selectMedia(data, domDiscs, 'Disk 1 von 2 (CD)\nDisk 2 von 2 (CD)', 'CD').discs, domDiscs);
    assert.equal(selectMedia(data, [], 'Disk 1 von 2 (CD)', 'CD').discs.length, 0);
});

test('missing medium count produces a warning; incomplete track data is not used', () => {
    const data = readStructuredRelease(structuredDoc(structuredFixture), structuredFixture.subjectOf.url);
    assert.match(selectMedia(data, [], '', 'CD').warning, /medium count/);
    const incomplete = { ...structuredFixture, subjectOf: { ...structuredFixture.subjectOf, numTracks: 10 } };
    assert.deepEqual(readStructuredRelease(structuredDoc(incomplete), structuredFixture.subjectOf.url).tracks, []);
});
