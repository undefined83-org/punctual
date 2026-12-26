# Design

The **Day** design, with history charts next to it. `src/app.css` holds the theme on the design system's token names;
`src/app.html` sets `data-theme` from the device. Components use only `var(--…)`.

- Text is Hanken Grotesk, bundled with the app. Code uses the system's fixed-width font.
- Light is a warm paper colour, dark a warm black. The main button is the text colour, so the only
  strong colours on the screen are the states of the jobs.
- Red covers a whole row. It is used for nothing but a job that did not run or failed.

## A state is never only a colour

| Outcome | On the time line | In a day square |
|---|---|---|
| Ran | Solid bar | Plain |
| Late | Round dot | Dot |
| Did not run | Tall hollow box | Cross |
| Failed | Tall filled box | Cross |
| Not known | Dashed outline | Dashed outline |
| Expected | Thin outline | |

Marks closer than 11 pixels become one mark that keeps the worst outcome.

## Checks

`pnpm test:ui` opens every state in Chromium at 360 and 1280 pixels, light and dark, and fails on
an axe finding, a page error or a page wider than the screen. `UI_SHOTS=<folder>` keeps a picture
of each. It needs `TEST_DATABASE_URL`, as the integration tests do, and a Playwright browser.
