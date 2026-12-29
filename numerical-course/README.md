# Numerical computation: a full course

A browser course in numerical computation, from floating point to finite differences,
finite volumes, finite elements, spectral and particle methods. Each chapter has an
explanation, exercises solved in Python on the page itself, and at least two sets of questions.

| Folder | What it holds |
|---|---|
| `src/chapters/` | One text file per chapter: explanation, problems and quizzes |
| `src/run/` | One runnable program per exercise: the given data, a line `#---`, then the solution |
| `src/books.txt` | The 100 reference books, each with the record its title was checked against |
| `site/` | The app itself: static files, no server code |
| `tools/build.py` | Runs every code sample, computes every number and writes `site/ch/` |
| `tools/get_python.py` | Fetches Python, NumPy, SciPy and SymPy for the browser into `site/py/` |
| `tools/check.mjs`, `tools/check-run.mjs` | Browser tests: the pages and labs, and every program run in the page |

Numbers in the solutions are not typed by hand. `build.py` computes them, so a wrong
formula fails the build or shows up in the printed result.

## Build

    pip install -r tools/requirements.txt
    npm --prefix tools install
    python tools/build.py
    python tools/get_python.py     # about 78 MB, not kept in git

## Run

    python -m http.server -d site 8000

Then open http://localhost:8000.

The exercises run in the reader's browser with [Pyodide](https://pyodide.org) (MPL 2.0), so no server is needed.
NumPy, SciPy and SymPy are BSD licensed.
