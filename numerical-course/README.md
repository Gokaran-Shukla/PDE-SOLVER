# Numerical computation: a full course

A browser course in numerical computation, from floating point to finite differences,
finite volumes, finite elements, spectral and particle methods. Each chapter has an
explanation, tested code, worked problems with full solutions, and at least two quizzes.

| Folder | What it holds |
|---|---|
| `src/chapters/` | One text file per chapter: explanation, problems and quizzes |
| `src/books.txt` | The 100 reference books behind the syllabus |
| `site/` | The app itself: static files, no server code |
| `tools/build.py` | Runs every code sample, computes every number and writes `site/ch/` |

Numbers in the solutions are not typed by hand. `build.py` computes them, so a wrong
formula fails the build or shows up in the printed result.

## Build

    pip install -r tools/requirements.txt
    npm --prefix tools install
    python tools/build.py

## Run

    python -m http.server -d site 8000

Then open http://localhost:8000.
