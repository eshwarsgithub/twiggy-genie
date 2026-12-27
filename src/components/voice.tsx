"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "./dish";

/** The parts of the browser's speech recognition that we use. TypeScript does not include it. */
type Recognition = {
  lang: string; start: () => void; abort: () => void;
  onresult: (event: { results: { 0: { transcript: string } }[] }) => void;
  onerror: (event: { error: string }) => void; onend: () => void;
};
type SpeechWindow = { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

const PROBLEMS: Record<string, string> = {
  "not-allowed": "Allow the microphone in your browser to speak to Genie.",
  "no-speech": "I didn't hear anything. Try again.",
};

/** Puts speech in the message box and does not send it, so the user can check it first. */
export function VoiceButton({ onStart, onText, onProblem }: {
  onStart: () => void; onText: (text: string) => void; onProblem: (text: string) => void;
}) {
  const [listening, setListening] = useState(false);
  const active = useRef<Recognition | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  const speech = window as unknown as SpeechWindow;
  const Speech = speech.SpeechRecognition ?? speech.webkitSpeechRecognition;
  if (!Speech) return null;

  function toggle() {
    if (active.current) return active.current.abort();
    const recognition = new Speech!();
    recognition.lang = "en-IN"; // Also understands most Hinglish.
    recognition.onresult = (event) => onText(event.results[0]![0].transcript);
    recognition.onerror = ({ error }) => {
      if (error !== "aborted") onProblem(PROBLEMS[error] ?? "Voice isn't working right now. You can type instead.");
    };
    recognition.onend = () => { active.current = null; setListening(false); };
    active.current = recognition;
    onProblem("");
    onStart();
    setListening(true);
    recognition.start();
  }
  return (
    <button type="button" className={`voice ${listening ? "listening" : ""}`} aria-pressed={listening}
      title={listening ? "Stop listening" : "Speak to Genie"} aria-label={listening ? "Stop listening" : "Speak to Genie"} onClick={toggle}><Icon name="mic" size={24} /></button>
  );
}
