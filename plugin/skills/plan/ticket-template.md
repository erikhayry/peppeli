Keep the whole ticket under about 60 lines. Say each thing once; link existing
requirements and the code instead of copying them. Leave out a section that
doesn't apply (no requirements touched, no UI).

## Goal

<One sentence: the outcome, for the user or, for a chore, for the codebase.>

## Why

<What is wrong or missing today, in at most two sentences.>

## Done when

<Scenarios, as below. When a scenario doesn't fit: one line saying why, then a list of
checks that each end in "Verified by: <named test, command and result, threshold, doc
section, or human looks at X>".>

```gherkin
Feature: <the area, in the user's words>

  @REQ-<issue>-1
  Scenario: <what the user does, in a few words>
    Given <the state the user starts in>
    When <what the user does, with the UI text in quotes>
    Then <what the user sees>
```

## Existing requirements

- REQ-… (touched, unchanged), one line each, no restating
- Changes REQ-…: scenario "<title>" above replaces it and carries its id
- Removes REQ-… (obsolete)

## Views affected

<Views whose snapshot baselines should change, e.g. `landing`. "None" if no UI change.>

## Out of scope

<One line per item.>

## Notes for the tester and developer

<At most 5 pointers: files to start from, existing steps to reuse, risks.>
