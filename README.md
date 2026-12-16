# InkChat

InkChat is a local-first study app for writing on AI answers and asking follow-up questions about a specific passage. It is an independent course project, not affiliated with ChatGPT or Goodnotes.

- Write, highlight, erase, and circle text in the browser.
- Import text-based PPTX slides while preserving their original page numbers.
- Look up slides by page or by a local keyword search.
- Generate Python `range()` practice and reference answers without a model.
- Save conversations and annotations in the browser and print them together.

## Run locally

Python 3.11 or 3.12 is recommended. This project does not require a JavaScript build step.

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python app.py
```

Open <http://127.0.0.1:8000/>. Without a model key, the app shows an offline demo. For live model calls, configure your own `OPENCODE_API_KEY` in the process environment; never commit a key. For trusted-LAN iPad pairing, run `python ipad.py` and open <http://127.0.0.1:8000/ipad.png> on the Mac. Keep that temporary pairing code private.

## Code map

| File | Role |
| --- | --- |
| `app.py` | FastAPI routes, PPTX parsing, request validation and streaming |
| `retrieval.py` | Local slide lookup and keyword retrieval |
| `range_practice.py` | Deterministic Python practice exercises |
| `ipad.py` | Mac launcher and temporary local-network pairing |
| `static/` | Browser UI, handwriting, local storage and print layout |
| `licenses/` | License notices for bundled third-party components |

The app does not perform OCR on image-only slides. Notes and conversations are stored in the current browser; they do not sync across devices. Live requests can send selected text, slide excerpts, and the question image to the configured model provider. Upload only materials you are allowed to share with that provider.

AI coding tools assisted development. Bundled third-party notices are retained in `licenses/`.
