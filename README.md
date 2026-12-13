# The AI Job Deck

A live dashboard for tracking job applications: pipeline, replies, analytics and
predictions (reply timing, interview chances, a 14-day reply forecast).

## Privacy model

- The site is static and runs entirely in the browser.
- The only data in this repository is `data/deck.enc.json`, which is encrypted
  with AES-256-GCM using a key derived (PBKDF2-SHA256, 600k iterations) from a
  passphrase that is never stored here. Without the passphrase it is unreadable.
- `tools/build_deck.py` drops contact details, phone numbers, emails and salary
  history before encrypting, so even the decrypted data holds only job details.
- `.gitignore` blocks spreadsheets, CSVs, keys and env files from being committed.
- The page sends no analytics, loads nothing from third parties (strict CSP) and
  asks search engines not to index it.

## Updating the data

```
python3 tools/build_deck.py <tracker.xlsx> <passphrase-file> data/deck.enc.json
```

Commit only `data/deck.enc.json`. The open page picks up the new file within a minute.
