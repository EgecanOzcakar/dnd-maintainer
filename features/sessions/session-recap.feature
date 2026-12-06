@future
Feature: Generate an AI session recap
  As a Dungeon Master,
  I want an AI to draft a player-facing recap from my session notes,
  So that I can share "last time on..." with my players without writing it by hand.

  # decision (seam): the recap is drafted by a Supabase edge function named
  # "session-recap", called via supabase.functions.invoke. The API key stays
  # server-side; the browser never talks to the model provider directly.
  # decision (input): the request carries the session's DM notes, loot table and
  # experience awarded. Encounters are out of scope for this first pass.
  # decision (output): the draft is written into the existing player-facing
  # `summary` column. No new column, and nothing is saved until the DM accepts it.
  # decision (review): the DM always reviews the draft first. Accept saves it,
  # discard throws it away. The AI never writes straight to the session.
  # assumption: only the campaign owner (DM) sees the control; player visibility
  # follows features/collaboration once that is implemented.

  Background:
    Given a campaign named "Sunless Citadel" with a session named "Into the Ravine"

  Scenario: The DM generates a recap draft from session notes
    Given the session has DM notes "The party fought kobolds and freed Meepo."
    And the recap service will reply "Last time, our heroes freed Meepo the kobold."
    When the DM generates a recap
    Then the recap service was sent the session notes
    And the recap draft "Last time, our heroes freed Meepo the kobold." is shown for review

  Scenario: Loot and experience are included in the recap request
    Given the session has DM notes "Cleared the gatehouse."
    And the session awarded 300 experience
    And the session loot includes "Potion of Healing"
    And the recap service will reply "The party claimed a Potion of Healing."
    When the DM generates a recap
    Then the recap service was sent 300 experience
    And the recap service was sent the loot "Potion of Healing"

  Scenario: Accepting the draft saves it as the session summary
    Given the session has DM notes "The party fought kobolds and freed Meepo."
    And the recap service will reply "Last time, our heroes freed Meepo the kobold."
    When the DM generates a recap
    And the DM accepts the recap draft
    Then the session summary is saved as "Last time, our heroes freed Meepo the kobold."

  Scenario: Discarding the draft leaves the summary unchanged
    Given the session has DM notes "The party fought kobolds and freed Meepo."
    And the session summary is "Hand-written recap."
    And the recap service will reply "Last time, our heroes freed Meepo the kobold."
    When the DM generates a recap
    And the DM discards the recap draft
    Then the session summary is still "Hand-written recap."

  Scenario: Accepting a draft over an existing summary asks for confirmation first
    Given the session has DM notes "The party fought kobolds and freed Meepo."
    And the session summary is "Hand-written recap."
    And the recap service will reply "Last time, our heroes freed Meepo the kobold."
    When the DM generates a recap
    And the DM accepts the recap draft
    Then the DM is asked to confirm replacing the existing summary
    And the session summary is still "Hand-written recap."

  Scenario: A session with no notes cannot be recapped
    Given the session has no DM notes
    When the DM opens the session
    Then the generate recap control is disabled
    And the DM sees that notes are needed to generate a recap

  Scenario: A failed recap request shows an error and keeps the summary
    Given the session has DM notes "The party fought kobolds and freed Meepo."
    And the session summary is "Hand-written recap."
    And the recap service will fail
    When the DM generates a recap
    Then a recap error is shown
    And the session summary is still "Hand-written recap."
