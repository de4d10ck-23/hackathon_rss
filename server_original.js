const express = require('express');
const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const fs = require('fs');

puppeteer.use(StealthPlugin());

const app = express();
const PORT = 3005;
const MAX_POSTS = 10;

app.use(express.static('public'));

app.get('/api/scrape', async (req, res) => {

    const fbUrl = 'https://www.facebook.com/sogod.water.district';

    let browser;

    try {

        browser = await puppeteer.launch({
            headless: false,
            args: [
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--disable-notifications',
                '--window-size=1400,1000'
            ]
        });

        const page = await browser.newPage();

        await page.setViewport({
            width: 1400,
            height: 1000
        });

        await page.setUserAgent(
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36'
        );

        // ─────────────────────────────
        // LOAD COOKIES
        // ─────────────────────────────

        const cookiePath = './fb_cookies.json';

        if (fs.existsSync(cookiePath)) {

            try {

                const cookies = JSON.parse(
                    fs.readFileSync(cookiePath, 'utf8')
                );

                await page.setCookie(...cookies);

                console.log(
                    `Loaded ${cookies.length} cookies.`
                );

            } catch (e) {

                console.log('Cookie load failed.');
            }
        }

        // ─────────────────────────────
        // OPEN FACEBOOK
        // ─────────────────────────────

        console.log('Opening Facebook...');

        await page.goto(fbUrl, {
            waitUntil: 'networkidle2',
            timeout: 90000
        });

        await sleep(6000);

        // ─────────────────────────────
        // CLOSE POPUP
        // ─────────────────────────────

        try {

            const closeBtn = await page.$(
                'div[aria-label="Close"]'
            );

            if (closeBtn) {

                await closeBtn.click();

                console.log('Popup closed.');

                await sleep(1500);
            }

        } catch (e) {}

        const collected = new Map();

        // ─────────────────────────────
        // MAIN LOOP
        // ─────────────────────────────

        for (let pass = 0; pass < 10; pass++) {

            console.log(`Pass ${pass + 1}`);

            // ─────────────────────────
            // EXPAND SEE MORE
            // ─────────────────────────

            const buttons = await page.$$(
                '[role="button"]'
            );

            for (const btn of buttons) {

                try {

                    const text = await page.evaluate(
                        el => el.innerText?.trim()
                            ?.toLowerCase() || '',
                        btn
                    );

                    if (
                        text === 'see more' ||
                        text === 'tingnan pa'
                    ) {

                        await page.evaluate(el => {

                            el.scrollIntoView({
                                block: 'center'
                            });

                        }, btn);

                        await sleep(300);

                        await page.evaluate(
                            el => el.click(),
                            btn
                        );

                        await sleep(1000);
                    }

                } catch (e) {}
            }

            // ─────────────────────────
            // SCRAPE POSTS
            // ─────────────────────────

            const posts = await page.evaluate(() => {

                const results = [];

                const messageBlocks =
                    document.querySelectorAll(
                        '[data-ad-rendering-role="story_message"]'
                    );

                messageBlocks.forEach(block => {

                    let text =
                        block.innerText?.trim() || '';

                    // Ignore tiny posts
                    if (text.length < 20) return;

                    // Ignore truncated posts
                    if (
                        text.includes('See more') ||
                        text.includes('… See more') ||
                        text.endsWith('…')
                    ) {
                        return;
                    }

                    // Find parent container
                    let container = block;

                    for (let i = 0; i < 6; i++) {

                        if (!container.parentElement) {
                            break;
                        }

                        container =
                            container.parentElement;
                    }

                    // IMAGE
                    let image = null;

                    const imgs = Array.from(
                        container.querySelectorAll('img')
                    );

                    for (const img of imgs) {

                        const src = img.src || '';

                        const w =
                            img.naturalWidth ||
                            img.width ||
                            0;

                        const h =
                            img.naturalHeight ||
                            img.height ||
                            0;

                        if (w < 150 || h < 150) {
                            continue;
                        }

                        if (!src.includes('fbcdn.net')) {
                            continue;
                        }

                        image = src;

                        break;
                    }

                    results.push({
                        content: text,
                        image
                    });

                });

                return results;

            });

            console.log(
                `Detected ${posts.length} valid posts`
            );

            // ─────────────────────────
            // STORE UNIQUE POSTS
            // ─────────────────────────

            for (const post of posts) {

                // Better dedupe key
                const key = post.content
                    .substring(0, 200);

                if (!collected.has(key)) {

                    collected.set(key, post);

                    console.log(
                        `Added (${collected.size}/${MAX_POSTS})`
                    );
                }

                if (collected.size >= MAX_POSTS) {
                    break;
                }
            }

            if (collected.size >= MAX_POSTS) {
                break;
            }

            // ─────────────────────────
            // SCROLL
            // ─────────────────────────

            await page.evaluate(() => {

                window.scrollBy(0, 2000);

            });

            await sleep(2500);
        }

        // ─────────────────────────────
        // FINAL
        // ─────────────────────────────

        const finalPosts = Array.from(
            collected.values()
        ).slice(0, MAX_POSTS);

        console.log(
            `Scraped ${finalPosts.length} posts.`
        );

        await browser.close();

        res.json(finalPosts);

    } catch (err) {

        console.error('ERROR:', err);

        if (browser) {
            await browser.close();
        }

        res.status(500).json({
            error: err.message
        });
    }
});

function sleep(ms) {

    return new Promise(resolve => {
        setTimeout(resolve, ms);
    });

}

app.listen(PORT, () => {

    console.log(
        `Server running at http://localhost:${PORT}`
    );

});