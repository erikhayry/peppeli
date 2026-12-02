Keep the whole ticket under about 60 lines. Say each thing once; link existing
requirements and the code instead of copying them. Leave out a section that
doesn't apply (no requirements touched, no UI).

## Problem

<What the user wants and why, in at most three sentences.>

## Scenarios

What you approve. Each scenario becomes one requirement and one test.

```gherkin
Feature: <the area, in the user's words>

  Scenario: <what the user does, in a few words>
    Given <the state the user starts in>
    When <what the user does, with the UI text in quotes>
    Then <what the user sees>
```

## Existing requirements

- REQ-… (touched, unchanged), one line each, no restating
- Changes REQ-…: scenario "<title>" above replaces it
- Removes REQ-… (obsolete)

## Views affected

<Views whose snapshot baselines should change, e.g. `landing`. "None" if no UI change.>

## Out of scope

<One line per item.>

## Notes for the tester and developer

<At most 5 pointers: files to start from, existing steps to reuse, risks.>
