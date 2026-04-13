# ChatFold - Collapse long conversations in ChatGPT

ChatFold is a Chrome extension that keeps long ChatGPT conversations easier to read by hiding older turns and leaving only the most recent turns visible. Made by ChatGPT.

## Features

- Hide older turns in long ChatGPT conversations
- Keep only the most recent N turns visible
- Restore all hidden turns at any time
- Optional auto-collapse when new turns appear
- Minimal permission model

## Why this exists

Long ChatGPT threads can become heavy and harder to navigate. ChatFold helps reduce visual clutter by collapsing older turns so that the current working context stays focused.

## Supported sites

- `https://chatgpt.com/*`
- `https://chat.openai.com/*`

## Permissions

This extension uses:

- `storage`: saves local preferences such as the number of recent turns to keep visible and whether auto-collapse is enabled

It does **not** use:

- remote code loading
- external APIs
- analytics
- background network requests
- unnecessary tab permissions

## Installation

### Load unpacked in Chrome

1. Download or clone this repository.
2. Open `chrome://extensions/` in Chrome.
3. Turn on **Developer mode**.
4. Click **Load unpacked**.
5. Select the project folder.
6. Open ChatGPT and refresh the page.

## Usage

1. Open a ChatGPT conversation.
2. Click the ChatFold extension icon.
3. Set how many recent turns you want to keep visible.
4. Click **Collapse now**.
5. Use **Restore all** to show everything again.

## How it works

ChatFold runs as a content script on supported ChatGPT pages.  
It detects conversation turns in the page DOM and hides older turn containers while keeping recent turns visible.

This extension is designed to be conservative:
- local-only settings
- no remote data transmission
- no external dependencies required for runtime

## Limitations

- ChatGPT UI changes may break DOM selectors
- This extension collapses rendered DOM after page load; it does not change ChatGPT’s internal rendering pipeline
- Behavior may vary if ChatGPT changes its page structure

## Repository structure

```text
.
├─ manifest.json
├─ content.js
├─ popup.html
├─ popup.js
├─ icons/
├─ README.md
├─ LICENSE
└─ SECURITY.md
