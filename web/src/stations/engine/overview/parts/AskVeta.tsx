import { useMemo, useState } from 'react';
import { Btn, Meta, Panel } from '../../../../components/kit/kit';
import { ASK_QUESTIONS, askAnswer, type AskData, type AskId } from '../askVeta';
import styles from '../TaskFirst.module.css';

/** Four preset questions answered from the data on this screen; the answer names its source. */
export function AskVeta({ data }: { data: AskData }) {
  const [askId, setAskId] = useState<AskId>('needs');
  const answer = useMemo(() => askAnswer(askId, data), [askId, data]);

  return (
    <Panel
      className={styles.ask}
      aria-label="Ask Veta"
      title="Ask Veta"
      meta="Preset questions from this screen"
    >
      <div className={styles.askQuestions} role="group" aria-label="Questions">
        {ASK_QUESTIONS.map((item) => (
          <Btn
            key={item.id}
            className={styles.askBtn}
            variant={askId === item.id ? 'chosen' : 'outline'}
            aria-pressed={askId === item.id}
            data-testid={`ask-${item.id}`}
            onClick={() => setAskId(item.id)}
          >
            {item.question}
          </Btn>
        ))}
      </div>
      <div className={styles.askAnswer} aria-live="polite" data-testid="ask-answer">
        <p>{answer.answer}</p>
        <span data-testid="ask-source">
          <Meta>Source: {answer.source}</Meta>
        </span>
      </div>
    </Panel>
  );
}
