# Where?

**Find a character hidden in an illustration, using colour matching and shape verification. Everything runs in your browser.**

![The alien found in the space scene: dashed suspect frame, 70 % confidence, scale, rotation and mirroring reported](docs/screenshots/03-verdict.png)

| Golden test (spec: IoU ≥ 0.7) | Unseen synthetic benchmark | False alarms                     | Search time                                       | Memory leaks             |
| ----------------------------- | -------------------------- | -------------------------------- | ------------------------------------------------- | ------------------------ |
| **IoU 0.88**                  | **67 % top-1**, IoU 0.53   | **8 %** (was 58 % before tuning) | **1–3 s** typical, exceptions 4–6 s and more (§9) | **0** after 100 searches |

📄 **Test documentation:** [Testing Document](docs/TestingDocumentWhere.pdf) · [Re-Testing Report](docs/Re-Testing%20Where.pdf)
---

## Contents

1. [The problem](#1-the-problem)
2. [The application](#2-the-application)
3. [How the search works](#3-how-the-search-works)
4. [Architecture](#4-architecture)
5. [Key design decisions](#5-key-design-decisions)
6. [Results](#6-results)
7. [Quality and security](#7-quality-and-security)
8. [What the evaluation taught us](#8-what-the-evaluation-taught-us)
9. [Limitations and future work](#9-limitations-and-future-work)
10. [Running the project](#10-running-the-project)

---

## 1. The problem

Picture a busy illustration (a space scene, a crowd, a game level) and one specific character hidden
in it. You know what the character looks like, or at least its colours. **Where is it?**

The character may be scaled anywhere from 0.2× to 3×, rotated, mirrored, partly covered, JPEG-compressed,
or drawn in a different pose. The same colours may also appear elsewhere in the picture.

Constraints that shaped the solution:

- **No training data.** There is one reference image per character, not thousands, so a trained
  detector is not an option. The method has to work from a single example.
- **Privacy.** The user's images must never leave their machine: no server uploads.
- **Explainability.** The application has to _show_ why it decided what it decided.
- **Speed.** A 24-megapixel scene should be answered in about 1–3 seconds.

The answer is a classical computer-vision pipeline: a **fast colour sieve** that proposes candidates,
followed by a **detailed verification** of colour proportions and shape. It is written once in
TypeScript on top of OpenCV compiled to WebAssembly and runs unchanged in the browser and in Node.

---

## 2. The application

The interface follows a three-phase story: **the scene → the suspect → the verdict**. Its tone is
deliberately playful, with a page that has "trust issues": _"Your images never leave this browser. We checked."_

| Start                                          | Scene and suspect loaded                                                 |
| ---------------------------------------------- | ------------------------------------------------------------------------ |
| ![Start screen](docs/screenshots/01-start.png) | ![Scene and reference loaded](docs/screenshots/02-scene-and-suspect.png) |

### Three ways to describe the suspect

| Mode                    | Input                                            | What the search uses                                    |
| ----------------------- | ------------------------------------------------ | ------------------------------------------------------- |
| **A · Reference image** | A PNG with transparency (or any image + GrabCut) | Colour palette, proportions **and** shape               |
| **B · Pick colours**    | 1–4 clicks on the scene with an eyedropper       | Colours only                                            |
| **C · Colour words**    | Text such as `"blue, dark red"`                  | Colours only; words are parsed into CIE Lab + tolerance |

| Colour words: _"muted green, dark muted green"_             | Nobody there: correct rejection with reason     |
| ----------------------------------------------------------- | ----------------------------------------------- |
| ![Colour-word search](docs/screenshots/06-colour-words.png) | ![Not found](docs/screenshots/07-not-found.png) |

### The verdict

- A **spotlight** dims everything except the match; the view zooms to it (capped at 4×, so context stays visible).
- Reported values: confidence, position, **scale, rotation and mirroring** of the match.
- Duplicates: _"N more look suspiciously similar."_
- Edge cases are explained instead of failing silently: no match above the threshold (the closest
  candidate is shown in the debug panel), a character cut off at the image border (confidence
  lowered), characters below 12 px (out of scope).

### "Under the hood (for skeptics)"

Every stage of the pipeline is visible: the extracted palette, the back-projection heatmap, the
thresholded mask, all candidates on the scene, and the score table with the reason for each rejection.

![Debug panel: palette, heatmap in which only the alien lights up, mask, verification scores](docs/screenshots/05-pipeline-panel.png)

<details>
<summary>Candidates drawn on the scene · phone layout</summary>

| Candidates on the scene                                       | Phone (390 px)                                   |
| ------------------------------------------------------------- | ------------------------------------------------ |
| ![Candidates overlay](docs/screenshots/04-under-the-hood.png) | ![Mobile layout](docs/screenshots/08-mobile.png) |

</details>

---

## 3. How the search works

```mermaid
flowchart LR
    R[Reference image] --> M[Character model<br/>K-means palette · Lab histogram<br/>rigid-part template · silhouette]
    S[Scene] --> D[Downscale to 1500 px]
    M --> B
    D --> B[Back-projection<br/>heatmap]
    B --> T[Otsu threshold<br/>+ morphological closing]
    T --> C[Top 30 blobs<br/>= candidates]
    C --> V[Verification on full resolution<br/>S_color · S_proportion · S_shape]
    V --> O[Best match + others<br/>or best rejected]
    V -. "weak signal, nothing accepted:<br/>second look, size-independent score" .-> B
```

### Step 0 — Character model

From the reference's opaque pixels, `buildReferenceModel` produces:

- a **palette** of up to 6 colours via K-means in CIE Lab with a **fixed seed**, so results are reproducible;
- a ΔE-smoothed **Lab histogram**;
- the **rigid part**: the top 55 % of the character (hat, head, torso), used as a shape template;
- the **full silhouette**, used to check the scale.

References without transparency go through **GrabCut** (5 iterations) on a rectangle the user draws.

### Step 1 — Candidates (fast, on a copy at most 1500 px wide)

1. **Ratio-histogram back-projection.** Each pixel gets a score for how typical its colour is of the
   character _and_ how rare it is in the scene, so colours common in the scene (a blue sky) are damped.
2. Gaussian blur, then an **Otsu threshold** with a floor, then **morphological closing** at two
   kernel sizes, so a character split by its outlines still forms one blob.
3. The **30 best blobs** by colour score become candidates.
4. **Second look for weak signals.** The ratio score above is scaled by a fixed constant, so a
   character that covers a large part of the scene gets a weak heatmap. When the signal was weak
   (the Otsu threshold hit its floor) and nothing was accepted, steps 1–3 run once more with a
   **size-independent** score: each colour is compared with the most distinctive colours of the
   character in _this_ scene. A match from this second look must clear a stricter **70 %** bar,
   and the verdict says that it needed a second look.

### Step 2 — Verification (detailed, on full-resolution crops)

| Score          | Question it answers                       | How                                                                                                                                           |
| -------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `S_color`      | Are these the right colours?              | Bhattacharyya coefficient between ΔE-smoothed Lab histograms                                                                                  |
| `S_proportion` | Are they in the right _amounts_?          | Palette-share intersection, weighted by how distinctive each colour is in this scene; **hard rule** against "a bluish blob in the background" |
| `S_shape`      | Is it the right shape, at the right size? | √(edge correlation × silhouette fit), see below                                                                                               |

**Shape.** Masked `TM_CCOEFF_NORMED` template matching on dilated Canny edges of the rigid part,
over 12 rotations × mirroring, then a sweep over scales. Edge correlation alone prefers templates
that are _too small_: a shrunken torso fits a head nicely. Every hypothesis is therefore also
scored by the **silhouette fit**, the F1 between the transformed full silhouette and the
character-coloured pixels around the hit. Too small leaves colour uncovered; too large covers
background.

The search starts from up to **two scale guesses**: one from the amount of character colour in
the blob, one from the blob's bounding box (used only when its proportions could belong to the
character). All 24 orientations are ranked by the combined edge × silhouette score at those
guesses, and the best three are refined over scales. Ranking by edges alone used to let small or
upside-down templates crowd out the right orientation before the silhouette was ever checked.

**Final score:**

$$\text{confidence} = 0.2\,S_\text{color} + 0.3\,S_\text{proportion} + 0.5\,S_\text{shape}, \qquad \text{accepted if} \ge 0.6$$

The weights and threshold were **calibrated** on synthetic data (§6). Colour-only modes (B and C)
renormalise the colour weights, because they have no shape.

### Step 3 — Result

- The box projected from the reference is **tightened to the character's colours** inside it, so a
  character in a different pose (sitting instead of walking) is not boxed with the reference's
  outstretched arms.
- Overlapping hits are merged (non-maximum suppression); the rest become _"N more similar"_.
- If nothing passes the threshold, the **best rejected candidate** and its reason are kept for the debug panel.

All parameters live in one file: [`packages/cv-core/src/defaults.ts`](packages/cv-core/src/defaults.ts).

---

## 4. Architecture

```mermaid
flowchart TB
    subgraph Browser
        UI[React UI<br/>SceneCanvas · SearchPanel · UnderTheHood]
        W[Web Worker<br/>OpenCV.js WASM + cv-core]
        UI -- "scene + query (transferable)" --> W
        W -- "progress · debug stages · result" --> UI
    end
    subgraph "Local server (optional)"
        API[Fastify API<br/>read-only]
        DB[(SQLite library.db<br/>+ PNG/JPEG files)]
        API --> DB
    end
    CLI[CLI<br/>import · seed · bench · calibrate] --> DB
    UI -- "library list / images" --> API
```

| Layer     | Technology                                      | Why                                                                               |
| --------- | ----------------------------------------------- | --------------------------------------------------------------------------------- |
| Algorithm | **OpenCV.js 4.12 (WebAssembly)**                | One implementation for the browser and Node; tests run on the same code users run |
| Language  | **TypeScript** (strict)                         | Types across the worker boundary, the API and the CLI                             |
| Frontend  | **React + Vite**, search in a **Web Worker**    | The UI never freezes; a search can be cancelled                                   |
| Backend   | **Fastify + SQLite** (`node:sqlite`)            | Local only, zero DevOps: the library is one folder you can copy                   |
| Testing   | **Vitest** + synthetic benchmark + golden scene | Unit, integration and end-to-end tests, plus measured accuracy                    |

The monorepo uses npm workspaces:

| Path               | Package          | Role                                                                                                                                                                    |
| ------------------ | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/cv-core` | `@where/cv-core` | The algorithm. `@where/cv-core/pure` is an OpenCV-free entry point (colours, parser, types) for the main thread, so the ~10 MB WASM bundle loads **only** in the worker |
| `packages/library` | `@where/library` | SQLite schema, migrations, repository, content-validated image import                                                                                                   |
| `apps/api`         | `@where/api`     | Read-only REST API for the scene/character library                                                                                                                      |
| `apps/web`         | `@where/web`     | The application                                                                                                                                                         |
| `tools/cli`        | `@where/cli`     | Library management, synthetic data generator, benchmark, calibration                                                                                                    |

---

## 5. Key design decisions

| Decision                                              | Rationale                                                                                               |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| **CIE Lab colour space, ΔE tolerances**               | Perceptually uniform; colour distance means the same thing for every hue                                |
| **Back-projection as a sieve**                        | Cheap enough to scan the whole scene; the expensive shape check only sees ~8 candidates                 |
| **Step 1 on a small copy, step 2 at full resolution** | Speed where it is safe, precision where it matters                                                      |
| **Seeded K-means**                                    | Identical palettes on every run and platform, so tests are reproducible                                 |
| **Rigid-part template matching**                      | Verifies the candidate is the character, not just "a bluish blob"; the rigid part survives pose changes |
| **Silhouette fit** in the shape score                 | Stops the shape check from choosing a scale that fits only part of the character                        |
| **Second look only when needed**                      | Keeps every earlier result unchanged and spends the extra time only on scenes where nothing was found   |
| **No server uploads**                                 | Privacy: the search runs entirely in the browser                                                        |
| **`withMats()` scoped memory**                        | WebAssembly memory is not garbage-collected; every `cv.Mat` is freed when its scope ends                |
| **SQLite + local files**                              | No infrastructure; the library is `library.db` plus a folder of images                                  |

---

## 6. Results

### Golden test: the scene from the specification

The specification's acceptance test: find the alien in the space scene; expected box
**(781, 206, 94, 150)**, required **IoU ≥ 0.7**.

|           | Box               | IoU         | Confidence |
| --------- | ----------------- | ----------- | ---------- |
| Expected  | (781, 206) 94×150 | —           | —          |
| **Found** | (780, 205) 96×167 | **0.88** ✅ | 0.70       |

This scene is harder than it looks: the reference alien **walks** while the alien in the scene
**sits**. Only the head and torso keep their shape (see §8).

### Synthetic benchmark

`npm run bench` generates scenes of 1600×1000 px with cluttered backgrounds and **distractor
characters of the same body plan**. Each case applies a random scale (0.2–3×, log-uniform), rotation
(0–360°), mirroring, brightness change (±15 %), occlusion (up to 30 %) and JPEG compression
(quality 60–95). 15 % of cases are negatives (character absent). A hit means IoU ≥ 0.5.

**On an unseen set (seed 2, not used for calibration or tuning)**:

| Configuration                                                     | Top-1 accuracy | Mean IoU |   False alarms | Time mean / p95 |
| ----------------------------------------------------------------- | -------------: | -------: | -------------: | --------------- |
| Before calibration                                                |         58.0 % |     0.49 |    58 % (7/12) | 1.61 / 3.33 s   |
| Calibrated                                                        |         60.2 % |     0.50 |     8 % (1/12) | 1.23 / 2.85 s   |
| **Final** (+ second look, scale guesses, silhouette-ranked shape) |     **67.0 %** | **0.53** | **8 % (1/12)** | 2.99 / 7.42 s   |

**Progress on the main set (seed 1), from the first measurement to the final version:**

| Version                                               |      Top-1 | Mean IoU | False alarms | Time mean / p95   |  Golden IoU |
| ----------------------------------------------------- | ---------: | -------: | -----------: | ----------------- | ----------: |
| First complete pipeline                               |     48.1 % |     0.39 |         89 % | 1.57 / 2.99 s     |           — |
| + silhouette fit (scale fix)                          |     60.5 % |     0.47 |         68 % | 1.61 / 3.06 s     |     0.19 ❌ |
| + pose-robust rigid part, box tightening, calibration |     56.8 % |     0.48 |   **10.5 %** | **1.23 / 2.59 s** | **0.88 ✅** |
| + second look, scale guesses, silhouette-ranked shape | **66.7 %** | **0.55** |       15.8 % | 3.31 / 8.71 s     | **0.88 ✅** |

<details>
<summary>Accuracy by condition (seed 1, before → after the second look and shape changes)</summary>

| Condition         | Cases |     Top-1 |    Mean IoU |
| ----------------- | ----: | --------: | ----------: |
| scale < 0.5       |    26 | 62 → 77 % | 0.53 → 0.64 |
| scale 0.5–1.5     |    35 | 71 → 71 % | 0.57 → 0.59 |
| scale > 1.5       |    20 | 25 → 45 % | 0.24 → 0.36 |
| upright (±15°)    |    10 | 50 → 50 % | 0.41 → 0.48 |
| rotated           |    71 | 58 → 69 % | 0.48 → 0.56 |
| mirrored          |    33 | 55 → 64 % | 0.44 → 0.55 |
| occluded          |    31 | 52 → 61 % | 0.40 → 0.47 |
| JPEG              |    57 | 63 → 70 % | 0.52 → 0.57 |
| brightness ±10 %+ |    31 | 58 → 68 % | 0.48 → 0.55 |

</details>

### Hand-drawn scenes

Synthetic sprites are rigid and simple, so the search was also measured on drawings:

- **The QA scenes** in [`images/`](images/): the same alien in three drawn scenes
  (`pictureA01–A03`) and the same scenes without it (`pictureB01–B03`). The alien in `pictureA01`
  covers 2 % of the picture and used to be missed (_"Nobody here"_, 38 %). It is now found with
  IoU 0.99 and 96 % confidence, and the three empty scenes stay empty. These six scenes are a
  regression test.
- **A procedurally drawn set** of 160 scenes, generated locally and not part of the repository:
  16 characters with different body shapes, head shapes, hats, limbs and palettes (saturated,
  muted, pastel, near-grey), placed at 0.1–4.5× on hills, rooms, forests, space and clutter
  backgrounds, rotated, mirrored, re-posed, partly covered, in camouflage colours, next to
  recoloured copies of themselves, in six resolutions.

| Drawn set (128 with the character, 32 without) | Found    | False alarms |
| ---------------------------------------------- | -------- | ------------ |
| Before                                         | 38 %     | 5 / 32       |
| **Now**                                        | **50 %** | 6 / 32       |

### Performance and memory

| Measurement                                 | Result                                                                   |
| ------------------------------------------- | ------------------------------------------------------------------------ |
| Golden scene (1280×720)                     | ~0.6 s                                                                   |
| Hand-drawn scenes (800×600 to 2400×1600)    | 1.3 s median, 3.0 s mean, 66 % under 3 s                                 |
| 1600×1000 synthetic scenes                  | 2.75 s median, 3.31 s mean, 8.71 s p95 (before: 1.23 s mean, 2.59 s p95) |
| **24 MP scenes** (6000×4000)                | **5.34 s mean**, 9.36 s p95 (before: 2.48 s mean, 3.88 s p95)            |
| Live `cv.Mat` objects after 100 searches    | **0**                                                                    |
| WebAssembly heap growth across 100 searches | **0 bytes**                                                              |

Searches are expected to take 1–3 s, but there are exceptions of 4–6 s and more, almost all of
them searches where the first pass found nothing and the second look runs (§9). The second look
and the wider shape search made the 24 MP scenes about twice as slow, so the specification's
target of 1–3 s for 24 MP is currently **not met** (it was met on average before these changes).

---

## 7. Quality and security

**101 automated tests**, run with a single command:

| Area                  | Tests | What they cover                                                                                                                                                                                                                                                             |
| --------------------- | ----: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Algorithm (`cv-core`) |    50 | RGB→Lab against reference values, deterministic K-means, colour-word parser, reference model, silhouette fit, size-independent heat (full heat at 0.2 %, 2 % and 20 % of the scene), `withMats()` freeing memory on success and on error, no heap growth over 50 iterations |
| Library (`library`)   |    17 | Image type detected by content (not file name), size limits, path traversal refused, migrations, deduplication, SQL-looking names stored as data                                                                                                                            |
| API (`api`)           |    19 | Pagination, validation (400), 404s, no internal paths in responses, image streaming with ETag/304, CORS, read-only                                                                                                                                                          |
| End-to-end (`cli`)    |    15 | Full search on synthetic scenes (IoU ≥ 0.7), "not found", colour mode, debug stages, **golden test**, the six hand-drawn QA scenes (found with IoU ≥ 0.7 or correctly empty)                                                                                                |

```bash
npm run check   # Prettier + ESLint + TypeScript in every workspace + all tests
```

**Security by design:**

- Scenes are processed **in the browser only**; the API is **read-only** and binds to `127.0.0.1`.
- **CORS** is limited to the web origin; responses carry `X-Content-Type-Options: nosniff`.
- All SQL is **parameterised**; there is no string-built SQL anywhere.
- Imported images are validated by **magic bytes and header**, never by extension, with size caps.
- Stored paths are resolved with a **path-traversal guard**; API errors never expose paths or SQL.
- Configuration comes from environment variables (`.env.example`); no secrets in the repository.

---

## 8. What the evaluation taught us

The project was developed **measurement-first**: every change was judged by the benchmark and the
golden scene, and changes that did not pay off were reverted. Five findings stand out.

**1 · Outline matching alone picks the wrong size.** A character was found in the right place but
boxed at a third of its size (IoU 0.11, yet _"75 % sure"_). The cause: normalised correlation does
not penalise small templates, so a shrunken torso fits the head. Adding the **silhouette fit**
fixed it (IoU 0.64) and raised accuracy from 48 % to 60 %.

**2 · Synthetic data hides real-world problems.** The golden scene first **failed** (IoU 0.19),
even though the colour stage had found the alien perfectly. The synthetic characters are rigid,
while the real alien sits instead of walking, and the "rigid" template included its arms. Shrinking
the rigid part to the head and torso and **tightening the box to the character's colours** brought
the golden IoU to **0.88**.

**3 · Validate calibration on data it has not seen.** The calibration set is a subset of the main
benchmark, so all configurations were compared on a **separate seed**. Calibration also proposed a
change that made 24 MP searches ~60 % slower for no accuracy gain, and it was rejected.

**4 · A fixed constant hides big characters.** A tester's drawing of the alien, covering 2 % of
the picture, was reported as _"Nobody here"_. The colours matched perfectly, but the colour score
was scaled for characters covering well under 1 % of a scene, so only the eye whites passed the
threshold. Making the score size-independent everywhere found more characters but quadrupled
false alarms; running it only as a **second look** when nothing was found kept the gain without
changing any earlier result.

**5 · The right answer was there but never checked.** On drawn scenes the candidate box was often
already correct (IoU 0.93–1.00) and the shape check still failed. It shortlisted orientations by
edge correlation alone, at a single scale guess, and the right orientation was dropped before the
silhouette was checked. With the true scale forced, four such scenes were boxed with IoU 0.95–0.99.
Ranking orientations by the combined score from two scale guesses fixes such cases. On the drawn
set the second look raised accuracy from 38 % to 48 % and the shape change to 50 %.

Ideas that were measured and **rejected**:

| Idea                                           | Outcome                                                                                             |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Scale range from the blob's bounding box       | Within noise and slower on its own; later used as a second scale guess with silhouette ranking (§3) |
| Canny thresholds scaled for enlarged templates | No effect: the hypothesis was not confirmed                                                         |
| Finer scale refinement (½ and ¼ steps)         | No gain, p95 above 4 s                                                                              |

The full engineering log, with every measurement, is in [`docs/PROCESS.md`](docs/PROCESS.md) (in Polish).

---

## 9. Limitations and future work

- **Search time: expect 1–3 s, with slow exceptions.** Most searches take about 1–3 seconds:
  the median is 1.3 s on the drawn set and 2.8 s on 1600×1000 synthetic scenes, and the golden
  scene takes about 0.6 s. Exceptions take **4–6 s, and a few much longer**: on the drawn set
  48 of 160 searches took over 4 s (24 of them 4–6 s, 24 over 6 s, at most 18 s); on the
  synthetic benchmark 32 of 100 took over 4 s (15 over 6 s, at most 13.7 s). Almost all slow
  cases are searches where the first pass found nothing, so the second look runs too (42 of the
  48 slow drawn scenes), often with a candidate near the image border. There the verification
  region is padded, every edge match costs about 50 ms instead of a few, and two scale guesses
  double the number of matches. Before these changes no search took longer than 3.5 s. Bounding
  the work per candidate is the next step.
- **Half of the drawn characters are still missed.** The most common causes on the drawn set are
  partial cover (36 % found), near-grey palettes (46 %) and characters larger than the reference
  (1–2×: 34 %). False alarms are rare: 6 of 32 empty scenes, all of them scenes that contain a
  recoloured copy of the character.
- **Large scales** remain the weakest area on synthetic data (scale > 1.5: 45 % top-1).
- **The rigid-part margin is narrow** for the golden scene: 55 % of the height works, 60 % does not.
- **Colour-only modes box the coloured part**, not necessarily the whole figure, because they have
  no shape to join the parts. The colour dictionary maps _"green"_ to a saturated green, so muted
  colours need a modifier (_"muted green"_).
- **24 MP scenes** take 5.3 s on average (9.4 s p95), above the 1–3 s target; before the second
  look and the wider shape search they took 2.5 s (3.9 s p95).
- **Characters below 12 px** are out of scope by design.
- The frontend is verified visually; it has no automated UI tests yet.

---

## 10. Running the project

Requires **Node.js ≥ 22**.

```bash
npm install
npm run seed      # optional: demo library (3 synthetic characters, 4 scenes)
npm run dev       # API on 127.0.0.1:3001, app on http://localhost:5173
```

Open the app, upload a scene (or pick one from the library), describe the suspect and press **Find it.**
To reproduce the golden test in the UI, use `tools/cli/test/fixtures/space-scene.png` as the scene
and `tools/cli/test/fixtures/alien.png` as the reference.

### Step by step

**Prerequisites:** [Git](https://git-scm.com/) and [Node.js](https://nodejs.org/) **22 or newer**
(npm comes with Node). Check them with:

```bash
git --version
node --version   # must print v22 or higher
npm --version
```

**1. Clone the repository and enter it**

```bash
git clone https://github.com/dominik-michalak/whereapp.git
cd whereapp
```

**2. Install all packages.** One command installs every workspace (`cv-core`, `library`, `api`,
`web`, `cli`), including OpenCV.js:

```bash
npm install
```

**3. (Optional) Create the configuration file.** The defaults already work; copy the file only if
you want to change ports or the library folder:

```bash
cp .env.example .env
```

**4. (Optional) Create the demo library**: 3 synthetic characters and 4 scenes, to pick from in the app:

```bash
npm run seed
```

**5. Start the program**: the API and the web app together:

```bash
npm run dev
```

Open **http://localhost:5173** in your browser. Stop both servers with `Ctrl+C`.

**6. (Optional) Run the production build instead of the dev servers**, in two terminals:

```bash
npm run build
npm run start -w @where/api       # terminal 1: API on 127.0.0.1:3001
npm run preview -w @where/web     # terminal 2: app on http://localhost:4173
```

**7. (Optional) Verify the project**: formatting, lint, type checks and all tests, then the benchmark:

```bash
npm run check
npm run bench
```

### Commands

| Command             | What it does                                                   |
| ------------------- | -------------------------------------------------------------- |
| `npm run check`     | Formatting, lint, type check and all tests                     |
| `npm run build`     | Production build of the web app                                |
| `npm run bench`     | Synthetic benchmark, writes `bench-results/bench-*.{json,csv}` |
| `npm run calibrate` | Parameter grid search, writes `bench-results/calibration.json` |

<details>
<summary>CLI: managing the local library</summary>

```bash
npm run where -- add-scene path/to/scene.jpg --name "Space"
npm run where -- add-character alien.png --scene 1 --bbox 781,206,94,150
npm run where -- add-appearance --scene 1 --character 2 --bbox x,y,w,h
npm run where -- list
npm run where -- migrate
npm run bench -- --sprites 20 --scenes 20 --seed 2 --params bench-results/calibration.json
```

Images are validated by content, stored as `library/<kind>/<sha256>.<ext>` and deduplicated by
hash. The library folder (`library.db` + images) is portable: copy it to move it.

</details>

<details>
<summary>REST API (read-only)</summary>

| Method | Path                           | Notes                                  |
| ------ | ------------------------------ | -------------------------------------- |
| GET    | `/api/health`                  |                                        |
| GET    | `/api/scenes?limit&offset`     | `limit` 1–200 (default 50)             |
| GET    | `/api/scenes/:id`              | includes known character `appearances` |
| GET    | `/api/scenes/:id/image`        | PNG/JPEG stream, `ETag` = SHA-256      |
| GET    | `/api/characters?limit&offset` |                                        |
| GET    | `/api/characters/:id`          | includes `appearances`                 |
| GET    | `/api/characters/:id/image`    |                                        |

Errors are returned as `{ error, message, statusCode }`. Configuration lives in `.env` (see `.env.example`).

</details>
