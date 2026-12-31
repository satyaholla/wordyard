import type { ReactNode } from "react";
import { LIMITS, WORD_LISTS, type Settings, type WordListId } from "../shared/settings";

interface Props { value: Settings; onChange: (s: Settings) => void; wordLists: WordListId[] }

export function RulesetFields({ value: s, onChange, wordLists }: Props) {
  const set = <K extends keyof Settings>(key: K, v: Settings[K]) => onChange({ ...s, [key]: v });
  const number = (key: keyof typeof LIMITS, label: string) => (
    <label>{label}
      <input type="number" required min={LIMITS[key][0]} max={LIMITS[key][1]} step={1}
        value={Number.isNaN(s[key]) ? "" : s[key]} onChange={(e) => set(key, e.target.valueAsNumber)} />
    </label>
  );
  const select = <K extends "clock" | "overtime" | "challenge">(key: K, label: string, options: Record<Settings[K], string>) => (
    <label>{label}
      <select value={s[key]} onChange={(e) => set(key, e.target.value as Settings[K])}>
        {Object.entries(options).map(([v, text]) => <option key={v} value={v}>{text as ReactNode}</option>)}
      </select>
    </label>
  );
  const check = (key: "showDefinitions" | "lowBagExchange" | "showTwoLetterWords" | "showOpponentTiles", label: string) => (
    <label className="check">
      <input type="checkbox" checked={s[key]} onChange={(e) => set(key, e.target.checked)} />
      {label}
    </label>
  );
  return (
    <div className="fields">
      <label>Word list
        <select value={s.wordList} onChange={(e) => set("wordList", e.target.value as WordListId)}>
          {(Object.keys(WORD_LISTS) as WordListId[])
            .filter((id) => wordLists.includes(id) || id === s.wordList)
            .map((id) => <option key={id} value={id}>{WORD_LISTS[id]}{wordLists.includes(id) ? "" : " (not installed)"}</option>)}
        </select>
      </label>
      {select("clock", "Clock", { total: "Total time per player", move: "Time per move", both: "Both" })}
      {s.clock !== "move" && <>
        {number("totalMinutes", "Total minutes each")}
        {select("overtime", "When total time runs out", { points: "Lose points", loss: "Lose the game" })}
        {s.overtime === "points" && <>
          {number("overtimePoints", "Points lost per minute over")}
          {number("overtimeCapMinutes", "Minutes over before losing")}
        </>}
      </>}
      {s.clock !== "total" && <>
        {number("moveSeconds", "Seconds per move")}
        {number("extensionSeconds", "Seconds opponents can add")}
      </>}
      {select("challenge", "Challenges", { double: "Double challenge", points: "Point penalty", none: "None: reject invalid words" })}
      {s.challenge === "points" && number("penaltyPoints", "Points lost for a failed challenge")}
      {s.challenge !== "none" && check("showDefinitions", "Show definitions after a challenge")}
      {check("lowBagExchange", "Allow exchanges with fewer than 7 tiles in the bag")}
      {check("showTwoLetterWords", "Show players the 2-letter words")}
      {check("showOpponentTiles", "Show opponent's tiles once the bag is empty (2 players)")}
    </div>
  );
}
