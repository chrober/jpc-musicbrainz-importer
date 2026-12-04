// ==UserScript==
// @name         JPC → MusicBrainz Importer
// @namespace    https://github.com/chrober/jpc-musicbrainz-importer
// @description  Import music releases from jpc.de into the MusicBrainz release editor.
// @version      0.1.2
// @license      MIT
// @match        https://www.jpc.de/jpcng/*/detail/*/hnum/*
// @match        https://jpc.de/jpcng/*/detail/*/hnum/*
// @downloadURL  https://raw.githubusercontent.com/chrober/jpc-musicbrainz-importer/main/jpc-musicbrainz-importer.user.js
// @updateURL    https://raw.githubusercontent.com/chrober/jpc-musicbrainz-importer/main/jpc-musicbrainz-importer.user.js
// @require      https://raw.githubusercontent.com/murdos/musicbrainz-userscripts/0d35cbc2fc679e20b7ff865c7945a3cc64f3615a/lib/mbimport.js
// @grant        none
// @run-at       document-idle
// ==/UserScript==

/* global MBImport */
(function () {
    'use strict';

    const PRODUCT_PATTERN = /\/hnum\/\d+/;
    const STOP_HEADING = /^(?:Mitwirkende|Herstellerinformationen|Sicherheits- und Herstellerinformationen|Bewertungen|Rezensionen|Weitere Ausgaben|Bitte beachten Sie|Ähnliche Artikel|Empfehlungen)/i;
    const FORMAT_NAMES = {
        CD: 'CD', DVD: 'DVD-Video', BLURAY: 'Blu-ray', SACD: 'SACD',
        LP: '12" Vinyl', VINYL: '12" Vinyl', SINGLE: '7" Vinyl', CASSETTE: 'Cassette',
    };

    function cleanText(value) {
        return String(value || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();
    }

    function formatName(text) {
        const value = cleanText(text).toUpperCase();
        if (/BLU[ -]?RAY/.test(value)) return FORMAT_NAMES.BLURAY;
        if (/SACD/.test(value)) return FORMAT_NAMES.SACD;
        if (/DVD/.test(value)) return FORMAT_NAMES.DVD;
        if (/\bCD\b/.test(value)) return FORMAT_NAMES.CD;
        if (/\b(7["”']|7 INCH)\b/.test(value)) return FORMAT_NAMES.SINGLE;
        if (/\b(LP|VINYL|SCHALLPLATTE|12["”'])\b/.test(value)) return FORMAT_NAMES.LP;
        if (/CASSETTE|MC\b/.test(value)) return FORMAT_NAMES.CASSETTE;
        return '';
    }

    function getField(lines, labelPattern) {
        const at = lines.findIndex(line => labelPattern.test(line));
        if (at < 0) return '';
        const inline = cleanText(lines[at].replace(labelPattern, '').replace(/^\s*:\s*/, ''));
        return inline || cleanText(lines[at + 1]);
    }

    function parseProductFacts(bodyText, heading) {
        const lines = String(bodyText).split(/\r?\n/).map(cleanText).filter(Boolean);
        // Browser title and Open Graph title use "(CD) – jpc" instead of "auf CD".
        const fullHeading = cleanText(heading).replace(/\s+/g, ' ')
            .replace(/\s*[–—|-]\s*(?:jpc(?:\.de)?\b.*)?$/i, '').trim();
        const medium = fullHeading.match(/\s+(?:auf\s+((?:\d+\s*)?(?:CDs?|LPs?|DVDs?|Blu-ray|SACD)(?:\s*,[^)]*)?)|\(((?:\d+\s*)?(?:CDs?|LPs?|DVDs?|Blu-ray|SACD)(?:\s*,[^)]*)?)\))$/i);
        const titleLine = medium ? fullHeading.slice(0, medium.index).trim() : fullHeading;
        const titleParts = titleLine.split(/:\s+/);
        const artist = titleParts.length > 1 ? titleParts.shift() : '';
        const title = titleParts.length ? titleParts.join(': ') : titleLine;
        const barcode = getField(lines, /^UPC\/EAN\s*:/i).replace(/\D/g, '');
        const dateText = getField(lines, /^Erscheinungstermin\s*:/i);
        const date = dateText.match(/\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/);
        const label = getField(lines, /^Label\s*:/i);
        const mediaFormat = formatName(medium?.[1] || medium?.[2] || '');
        return {
            artist: cleanText(artist), title: cleanText(title),
            barcode: /^(?:\d{8}|\d{12,14})$/.test(barcode) ? barcode : '',
            label: cleanText(label),
            year: date ? Number(date[3]) : undefined,
            month: date ? Number(date[2]) : undefined,
            day: date ? Number(date[1]) : undefined,
            format: mediaFormat,
        };
    }

    function parseDiscSectionsFromText(tracklistingText, defaultFormat) {
        const lines = String(tracklistingText).split(/\r?\n/).map(cleanText).filter(Boolean);
        const discs = [];
        let disc;
        let nextNumber = null;
        for (const line of lines) {
            const heading = line.match(/^(?:Disk|Disc)\s+(\d+)\s+von\s+\d+(?:\s*\(([^)]+)\))?/i);
            if (heading) {
                disc = { format: formatName(heading[2]) || defaultFormat || '', tracks: [] };
                discs.push(disc);
                nextNumber = null;
                continue;
            }
            if (!disc) continue;
            if (STOP_HEADING.test(line) || /^\b(?:Produktinformationen|Beschreibung)\b/i.test(line)) break;
            if (/^(?:Tracklisting|Tracklist|Titelliste|Titelverzeichnis|Titelliste anzeigen|Tracklisting anzeigen)$/i.test(line)) continue;
            let item = line.match(/^(\d{1,3})(?:\.|\s*[–-])?\s+(.+)$/);
            if (!item && /^\d{1,3}\.?$/.test(line)) {
                nextNumber = Number(line.replace('.', ''));
                continue;
            }
            if (!item && nextNumber !== null && !/^\d/.test(line)) {
                item = [line, String(nextNumber), line];
            }
            if (item) {
                const num = Number(item[1]);
                if (num === disc.tracks.length + 1) {
                    const title = cleanText(item[2]).replace(/^\d+\s+/, '');
                    if (title) disc.tracks.push({ title });
                }
            }
            nextNumber = null;
        }
        return discs.filter(d => d.tracks.length);
    }

    function textFromTracklisting(document) {
        const headings = [...document.querySelectorAll('h2, h3, h4, h5, h6, strong')]
            .filter(el => /^(?:Disk|Disc)\s+\d+\s+von\s+\d+/i.test(cleanText(el.textContent)));
        if (!headings.length) return document.body.innerText || document.body.textContent || '';

        let root = headings[0].parentElement;
        while (root && !headings.every(el => root.contains(el))) root = root.parentElement;
        const candidate = root?.innerText || root?.textContent || '';
        const lines = candidate.split(/\r?\n/).map(cleanText);
        const start = lines.findIndex(line => /^(?:Disk|Disc)\s+\d+\s+von/i.test(line));
        return start < 0 ? candidate : lines.slice(start).join('\n');
    }

    function findReleaseFacts(document, body = '') {
        const headings = [...document.querySelectorAll('h1')].map(element => element.textContent);
        const meta = selector => document.querySelector(selector)?.getAttribute('content');
        const candidates = [
            meta('meta[property="og:title"]'),
            document.title,
            meta('meta[name="twitter:title"]'),
            ...headings,
        ].filter(Boolean);
        const parsed = candidates.map(heading => parseProductFacts(body, heading));
        const titles = [...document.querySelectorAll('h2')].map(element => cleanText(element.textContent).replace(/\s+/g, ' '));
        return parsed.find(facts => facts.artist && facts.title && titles.includes(facts.title))
            || parsed.find(facts => facts.artist && facts.title && facts.format)
            || parsed.find(facts => facts.artist && facts.title)
            || parseProductFacts(body, '');
    }

    function parsePage(document, pageURL) {
        const body = document.body.innerText || document.body.textContent || '';
        const facts = findReleaseFacts(document, body);
        if (!facts.artist || !facts.title) return { error: 'Could not identify release artist/title.' };

        let discs = parseDiscSectionsFromText(textFromTracklisting(document), facts.format);
        if (!discs.length) discs = parseDiscSectionsFromText(body, facts.format);
        if (!discs.length) return { error: 'Could not read the tracklisting. Please expand “Tracklisting” first.' };
        if (discs.some(d => !d.format)) return { error: 'Could not determine all medium formats.' };

        const release = {
            title: facts.title,
            artist_credit: MBImport.makeArtistCredits([facts.artist]),
            type: '', status: 'official',
            year: facts.year, month: facts.month, day: facts.day,
            barcode: facts.barcode,
            labels: facts.label ? [{ name: facts.label, catno: '' }] : [],
            discs,
            urls: [{ url: pageURL, link_type: MBImport.URL_TYPES.purchase_for_mail_order }],
        };
        return { release };
    }

    function canonicalProductURL() {
        return location.origin + location.pathname;
    }

    // JPC may use a visually hidden H1 for the complete product name.
    // Prefer the visible album H2, and do not mount inside a hidden wrapper.
    function findMountHeading(document) {
        const h1 = document.querySelector('h1');
        const title = findReleaseFacts(document).title;
        const isVisible = element => {
            if (!element || !element.getClientRects().length) return false;
            const rect = element.getBoundingClientRect();
            const style = document.defaultView.getComputedStyle(element);
            return rect.width > 2 && rect.height > 2 &&
                style.visibility !== 'hidden' && style.display !== 'none';
        };
        return [...document.querySelectorAll('h2')].find(element =>
            title && cleanText(element.textContent) === title && isVisible(element)
        ) || (isVisible(h1) ? h1 : null);
    }

    function addUI(document) {
        if (!PRODUCT_PATTERN.test(location.pathname) || document.querySelector('#jpc-mb-import')) return;
        if (!document.body) return;
        const heading = findMountHeading(document);
        const panel = document.createElement('section');
        panel.id = 'jpc-mb-import';
        panel.style.cssText = 'margin:12px 0;padding:12px;border:1px solid #bbb;border-radius:5px;background:#f6f7fa;color:#222;max-width:680px';
        const caption = document.createElement('strong');
        caption.textContent = 'MusicBrainz';
        const controls = document.createElement('div');
        controls.style.cssText = 'margin-top:8px;display:flex;gap:8px;flex-wrap:wrap';
        const info = document.createElement('div');
        info.style.cssText = 'margin-top:6px;font-size:12px';
        panel.append(caption, controls, info);
        if (heading) {
            heading.insertAdjacentElement('afterend', panel);
        } else {
            // Keep the importer accessible even when the product heading is hidden
            // or is not rendered yet.
            panel.style.cssText += ';position:fixed;bottom:16px;right:16px;z-index:2147483647;max-width:min(360px,90vw);box-shadow:0 2px 8px #0003';
            document.body.append(panel);
        }

        function showError(message) {
            info.textContent = message;
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.textContent = 'Retry import';
            retry.addEventListener('click', refresh);
            controls.append(retry);
        }

        function refresh() {
            controls.replaceChildren();
            if (typeof MBImport === 'undefined') {
                showError('MusicBrainz helper library unavailable. Check Tampermonkey errors and reload.');
                return;
            }
            try {
                const result = parsePage(document, canonicalProductURL());
                if (result.error) {
                    console.warn('[JPC → MusicBrainz] Could not parse product:', {
                        title: document.title,
                        headings: [...document.querySelectorAll('h1, h2')].slice(0, 12).map(element => cleanText(element.textContent)),
                        ogTitle: document.querySelector('meta[property="og:title"]')?.getAttribute('content'),
                    });
                    showError(result.error);
                    return;
                }
                const release = result.release;
                const editNote = MBImport.makeEditNote(canonicalProductURL(), 'jpc.de', '', 'https://github.com/chrober/jpc-musicbrainz-importer');
                const container = document.createElement('div');
                container.innerHTML = MBImport.buildFormHTML(MBImport.buildFormParameters(release, editNote))
                    + MBImport.buildSearchButton(release);
                controls.append(...container.children);
                info.textContent = release.discs.length + ' medium/media · ' +
                    release.discs.reduce((n, d) => n + d.tracks.length, 0) +
                    ' tracks. Check all fields before submitting.';
            } catch (error) {
                console.error('[JPC → MusicBrainz] Import failed:', error);
                showError('Import error: ' + (error?.message || String(error)));
            }
        }
        refresh();
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { cleanText, formatName, parseProductFacts, parseDiscSectionsFromText, findReleaseFacts };
    }
    if (typeof document !== 'undefined') {
        function start() {
            if (!PRODUCT_PATTERN.test(location.pathname)) return;
            console.info('[JPC → MusicBrainz] v0.1.2 starting');
            function mount() {
                try {
                    addUI(document);
                } catch (error) {
                    console.error('[JPC → MusicBrainz] Initialization failed:', error);
                }
            }
            mount();
            // Reinsert the controls if a client-side render replaces the heading.
            const observer = new MutationObserver(() => {
                if (!document.querySelector('#jpc-mb-import')) mount();
            });
            observer.observe(document.body, { childList: true, subtree: true });
        }
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
        else start();
    }
})();
