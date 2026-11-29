# Batch 1 progress — Reliable RUL training and evaluation

## Completed

- Inspected the existing feature pipeline and training script.
- Retained engine IDs for CMAPSS windows and split train/test by engine, with a fixed seed.
- Made synthetic training an explicit `--dataset synthetic` choice; CMAPSS is the default.
- Limited saved feature means to the training partition.

## Remaining in Batch 1

- Add reproducible baseline comparisons, held-out evaluation reports, and plots.
- Run the official CMAPSS evaluation if the dataset can be obtained; otherwise document the limitation.
- Update the trainer, seeder, and READMEs for the explicit dataset choice and correct units.
- Run all relevant tests and commit each remaining logical improvement.

## Latest verified commit

- Starting point: `8f548a4` (`Update README.md`). Core split fix is tested and awaiting commit.

## Tests

- `python -m unittest discover -s backend/tests -v`: 3 passed on Python 3.13 with scikit-learn 1.7.2 and NumPy 2.3.5.

## Blockers and next step

- `backend/data/CMAPSSData.zip` is absent; no official CMAPSS metrics have been produced.
- Commit the tested core split fix, then build evaluation reporting without using held-out test data for model selection.
