Feature: Monster stat blocks
  As a Dungeon Master,
  I want to keep 5e stat blocks for my campaign's monsters and drop them into encounters,
  So that I can run combat without flipping through a book.

  # Spec-ahead: no monsters table, no Monsters page and no encounter page exist yet.
  # Built pages are expected at:
  #   /campaign/:campaignSlug/monsters                  -> src/pages/MonstersPage.tsx
  #   /campaign/:campaignSlug/encounter/:encounterId    -> src/pages/EncounterDetail.tsx
  # A monster is a campaign-scoped `monsters` row; a combatant made from one keeps a `monster_id`.
  # Proficiency bonus and XP come from the 2024 Monster Manual CR table.

  Background:
    Given the Dungeon Master is running the campaign "Ashfall"

  @future
  Scenario: A DM writes a stat block
    When the Dungeon Master creates a monster "Goblin Boss" with challenge rating "1", armor class 17 and 21 hit points
    Then the monster list shows "Goblin Boss"
    And the stat block for "Goblin Boss" shows "CR 1"
    And the stat block for "Goblin Boss" shows "AC 17"
    And the stat block for "Goblin Boss" shows "HP 21"

  @future
  Scenario Outline: Proficiency bonus and XP follow the challenge rating
    Given the monster "Test Creature" has challenge rating "<cr>"
    Then the stat block for "Test Creature" shows "Proficiency Bonus +<pb>"
    And the stat block for "Test Creature" shows "XP <xp>"

    Examples:
      | cr  | pb | xp      |
      | 0   | 2  | 10      |
      | 1/4 | 2  | 50      |
      | 5   | 3  | 1,800   |
      | 17  | 6  | 18,000  |
      | 30  | 9  | 155,000 |

  @future
  Scenario: Ability scores show their modifiers
    Given the monster "Ogre" has Strength 19 and Dexterity 8
    Then the stat block for "Ogre" shows "19 (+4)"
    And the stat block for "Ogre" shows "8 (-1)"

  @future
  Scenario: Only the action sections a monster has are shown
    Given the monster "Goblin" has an action "Scimitar" and a reaction "Parry"
    Then the stat block for "Goblin" shows the "Actions" section with "Scimitar"
    And the stat block for "Goblin" shows the "Reactions" section with "Parry"
    And the stat block for "Goblin" has no "Legendary Actions" section
    And the stat block for "Goblin" has no "Lair Actions" section

  @future
  Scenario: Legendary and lair actions
    Given the monster "Adult Red Dragon" has 3 legendary actions per round including "Tail Swipe"
    And the monster "Adult Red Dragon" has a lair action "Magma Eruption"
    Then the stat block for "Adult Red Dragon" shows the "Legendary Actions" section with "Tail Swipe"
    And the stat block for "Adult Red Dragon" shows "3/round"
    And the stat block for "Adult Red Dragon" shows the "Lair Actions" section with "Magma Eruption"
    And the stat block for "Adult Red Dragon" shows "initiative count 20"

  @future
  Scenario: Another campaign's monsters are not listed
    Given the monster "Goblin" exists in the campaign
    And a monster "Beholder" exists in another campaign
    Then the monster list shows "Goblin"
    And the monster list does not show "Beholder"

  @future
  Scenario: Adding a monster to an encounter makes an enemy combatant from its stat block
    Given the monster "Goblin" has armor class 15 and 7 hit points
    And an encounter "Ambush at the Ford" is being planned
    When the Dungeon Master adds "Goblin" to the encounter
    Then the encounter has an enemy combatant "Goblin" with 7 hit points and armor class 15
    And that combatant is linked to the monster "Goblin"

  @future
  Scenario: Adding the same monster twice numbers the combatants
    Given the monster "Goblin" has armor class 15 and 7 hit points
    And an encounter "Ambush at the Ford" is being planned
    When the Dungeon Master adds "Goblin" to the encounter
    And the Dungeon Master adds "Goblin" to the encounter
    Then the encounter has combatants "Goblin 1" and "Goblin 2"

  @future
  Scenario: A combatant opens its monster's stat block
    Given the monster "Goblin" has an action "Scimitar" and a reaction "Parry"
    And an encounter "Ambush at the Ford" has the monster "Goblin" as a combatant
    When the Dungeon Master opens the combatant "Goblin"
    Then the stat block shows "Scimitar"

  @future
  Scenario: Damage is tracked per combatant, not on the stat block
    Given the monster "Goblin" has armor class 15 and 7 hit points
    And an encounter "Ambush at the Ford" is being planned
    And the Dungeon Master has added "Goblin" to the encounter twice
    When the Dungeon Master deals 5 damage to "Goblin 1"
    Then "Goblin 1" has 2 hit points
    And "Goblin 2" has 7 hit points
    And the monster "Goblin" still has 7 hit points

  @future
  Scenario: Legendary actions are spent and refresh at the start of the monster's turn
    Given the monster "Adult Red Dragon" has 3 legendary actions per round including "Tail Swipe"
    And an encounter "Lair of Embers" has the monster "Adult Red Dragon" as a combatant
    When the Dungeon Master spends a legendary action for "Adult Red Dragon"
    Then "Adult Red Dragon" shows "2/3" legendary actions
    When the turn passes to "Adult Red Dragon"
    Then "Adult Red Dragon" shows "3/3" legendary actions

  @future
  Scenario: A lair takes its turn at initiative count 20
    Given the monster "Adult Red Dragon" has a lair action "Magma Eruption"
    And an encounter "Lair of Embers" has the monster "Adult Red Dragon" as a combatant
    Then the initiative order has a "Lair Actions" entry at 20

  @future
  Scenario: The encounter totals its monsters' XP
    Given the monster "Goblin" has challenge rating "1/4"
    And the monster "Goblin Boss" has challenge rating "1"
    And an encounter "Ambush at the Ford" is being planned
    And the Dungeon Master has added "Goblin" to the encounter twice
    And the Dungeon Master adds "Goblin Boss" to the encounter
    Then the encounter shows "Total XP 300"
