# OpenPAL 0.1.0 data and task rules

[中文版](OpenPAL-zh.md) · [Suggest a new adapter, field or replication study](https://github.com/GoCollars/OpenPAL/issues/new)

**Open Pet & Animal Longitudinal Data Standard**

The [OpenPAL repository](https://github.com/GoCollars/OpenPAL#readme) contains the CLI, two built-in tasks and a quickstart with synthetic audio. The code is licensed under Apache-2.0. Each dataset retains its own terms.

Install [OpenPAL](https://pypi.org/project/openpal/) with Python 3.11 or newer and list the built-in tasks.

```bash
python -m pip install "openpal[imu]==0.1.0"
openpal tasks
```

## Package

Open `metadata/manifest.json` first. A release pins its upstream sources, input SHA-256 checksums, files, table schemas, coverage, access and terms. The release ID is the SHA-256 of the sorted JSON manifest without the ID itself. Verify the expected ID separately when authenticating a release. Re-encoding files can change this ID.

Tables inherit the manifest's species, source namespace and clock unless a field supplies a more specific value. Each row has a string `record_id` unique in its table and a `source_locator` identifying a source row, range, archive member or source key. A global record key combines namespace, release, table and row ID. A release may omit tables with no rows.

| Path | One row represents | Field meaning |
| --- | --- | --- |
| data/entities.parquet | A confirmed subject | `animal_ref` joins source namespace and `subject_id` with a colon. `evidence_ref` identifies the upstream evidence. Identical numbers from different sources remain separate |
| data/sessions.parquet | A collection session | `session_id` is local to the release. `max_error_ms` bounds synchronization error in milliseconds when known. A missing bound prevents precise cross-device pairing |
| data/events/part-0.parquet | One labeled interval | `asset_ref` points to an asset. Start and end offsets are seconds from stream start, start inclusive and end exclusive. Layers may overlap |
| data/reports.parquet | A source record | Report-specific fields retain source units and labels. A report can have no animal key or no available recording |
| assets/index.parquet | One native stream or file | `uri` is a package-relative path. `frames` counts samples per channel or source rows. `sample_rate` is Hz. `sample_width` is bytes per channel sample. `axes` gives source column order when provided |
| metadata/codes.parquet | A label in a specific field | `field` identifies the annotation dimension. `raw_label` is its value. A source adapter may expand a shorthand code and retain the original separately |
| metadata/splits.parquet | One subject assignment | `split` is train, val or test. An asset's upstream `source_split` can be retained without an independently verified subject assignment |

Other source fields retain their upstream definitions unless transformed by the adapter. Treat unknown units as unknown. A missing value does not indicate a negative finding. Daily Gruen means use finite minute counts only. ADTB BR counts measure nonblank fields. They do not establish signal validity.

## Validation

`openpal validate PACKAGE` verifies declared files, types, row counts, identities, references, event bounds and the duplicate inventory. Structural failures return a nonzero exit code. The report separately describes identity, leakage, conflicts and licensing. UNKNOWN and RESTRICTED require review. Commercial tasks fail closed when permissions are unverified. A passing research task never grants rights to publish source assets.

`metadata/duplicates.json` groups matching file hashes, decoded signal hashes and supplied parent recording identifiers. Audio hashes cover PCM bytes. IMU hashes use ordered little-endian float64 axes where available. Group counts across hash types can overlap. Only comparable clip-level label fields are checked for disagreement. Missing parent identifiers, near-duplicates, clipped recordings and unverified time alignment remain limitations.

`openpal merge` stores relative paths and release IDs, rejects different snapshots of the same namespace and rescans cross-package groups. Treat the JSON file as a trusted local list of paths. A union is a logical view. It never implies a shared animal, session or clock.

## Task

Run `openpal tasks` to list the built-in tasks and split rosters. Use `openpal validate PACKAGE --task TASK --strict` before training. Choose `dog_behavior`, `cat_context` or a YAML path. The current policy removes every asset in a cross-split or conflicting group. The task fails if this empties a declared partition or the animal roster is incomplete. Inspect `excluded_assets` for affected records. Check actual class and window coverage after extraction.

- DogMove uses a 100 Hz neck signal in source column order by axis name. Each two-second window must have exactly one of the declared behaviors at every sample and that label must stay constant. Other annotations remain available. A polyphase filter reduces the rate to 50 Hz, then the loader crops the central 96 samples. It fits channel means and standard deviations on training windows and uses a standard deviation floor of 1e-6.
- CatMeows reads native 8 kHz signed 16-bit PCM into float32 and divides by 32768. Context is the target. Filenames, owner codes and IDs never enter the waveform. Multi-package audio requires matching rate, target semantics, classes and confirmed rosters.

The dataset exposes `ids`, `stats` and `excluded_assets` for audits. Save these with the task hash, release ID, seed, model configuration and predictions. The IMU loader materializes the corpus in memory. Audio is read on demand.
