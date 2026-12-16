<h1 align="center">InkChat</h1>
<p align="center"><strong>Write on an AI answer. Circle the part you want to ask about.</strong></p>
<p align="center">在 AI 回答上直接手写、划重点，圈住看不懂的那一段继续问。</p>
<p align="center"><a href="#demo--演示">Demo</a> · <a href="#core-features--核心功能">Features</a> · <a href="#run-locally--本地运行">Quick start</a> · <a href="#code-map--代码导览">Code map</a></p>

## Demo / 演示

![Current InkChat interface with grayscale controls and handwritten marks beside a Python example](docs/assets/current-annotated.webp)

*当前 GitHub 版本实拍，使用内置离线示例。 / Captured from the current GitHub build using the offline sample.*

InkChat started while I was reviewing CPS 4150 on an iPad with an AI answer and my Goodnotes notebook open side by side. I wanted to write **on the answer itself**.

[Watch the 44-second origin video / 看项目起源短片](https://raw.githubusercontent.com/jianzhiy666-alt/InkChat/main/docs/assets/inkchat-demo.mp4) · 中文字幕  
短片包含早期界面，现版以本页实拍为准。 / The origin video shows an earlier interface; the captures on this page show the current build.

## Core features / 核心功能

| 功能 | 试一次 |
| --- | --- |
| **手写批注** · Write, highlight and erase | 在 `range(1, 6)` 旁边写 **Why not 6?**。用橡皮擦去笔迹，原来的代码仍然在。 |
| **圈选追问** · Follow up on a passage | 圈住代码后发出文字或手写问题。前端定位原文及上下文，模型解释这一段，追问回到对应的回答下。 |
| **按页读课件** · Read slides by page | 上传有文字层的 `.pptx`，问「第 3 页讲了什么？」。Python 会保留幻灯片的原始编号，即使前一页没有文字。 |
| **离线 Python 练习** · Practice without a model | `range(6, 1, -2)` 返回 `[6, 4, 2]`。题目和参考答案由 Python 计算，不依赖模型。 |
| **浏览器保存与 PDF 导出** · Save and print | 回答和笔迹保存在当前浏览器。用「导出 PDF」把它们一起带进打印窗口。 |

### 圈选追问 / Ask about a passage

![A scoped follow-up about range(1, 6) in the current InkChat interface](docs/assets/current-follow-up.webp)

圈住代码就能针对这一行追问。这里展示的是内置离线解答，没有调用外部模型。 / This example uses InkChat's built-in offline response.

<details>
<summary><strong>查看业务流程图 / View the user workflow</strong></summary>

![InkChat workflow showing user input, the answer, scoped follow-up, annotation and PDF export](docs/assets/workflow.png)

</details>

## Run locally / 本地运行

Python **3.11 or 3.12** recommended. No JavaScript build step.

```bash
git clone https://github.com/jianzhiy666-alt/InkChat.git
cd InkChat
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python app.py
```

Open <http://127.0.0.1:8000/> in your browser. **No API key is needed** to try the offline sample, markup, text-based PPTX import or Python practice. Live Q&A needs your own `OPENCODE_API_KEY` in the process environment. Never put a key in the repository.

For an iPad on a **trusted local network**, start `python ipad.py` instead, open <http://127.0.0.1:8000/ipad.png> on the Mac and scan it from the iPad. Keep the pairing code private.

## Code map / 代码导览

| Source | What it does |
| --- | --- |
| [`static/main.js`](static/main.js), [`pen.js`](static/pen.js), [`rubber.js`](static/rubber.js) | Locate a passage on screen, draw a separate layer of SVG ink and erase strokes without altering the answer text. |
| [`app.py`](app.py) | Validate requests, parse PPTX, send selected text and a cropped question image to the model, and return the answer. |
| [`retrieval.py`](retrieval.py) | Resolve explicit slide numbers and retrieve short excerpts locally. |
| [`range_practice.py`](range_practice.py) | Validate inputs and generate deterministic exercises with Python's `range()`. |
| [`static/store.js`](static/store.js), [`static/print.js`](static/print.js) | Keep conversations and ink in the current browser and prepare the print view. |
| [`ipad.py`](ipad.py) | Start the Mac server with temporary iPad pairing on the local network. |

**Limits:** Image-only PPTX slides are not OCR'd. Conversations and ink are stored per browser and do not sync across devices. Live model requests may send the selected passage, relevant slide excerpts and a question image to the configured provider. Upload only materials you are allowed to share.

InkChat is an independent course project, not affiliated with ChatGPT or Goodnotes. AI coding tools assisted development. Bundled third-party notices are kept in [`licenses/`](licenses/).
