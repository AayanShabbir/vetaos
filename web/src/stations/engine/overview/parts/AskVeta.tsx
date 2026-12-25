import { useMemo, useState } from 'react';
import { Panel } from '../../../../components/deck';
import { Btn, Meta } from '../../../../components/kit/kit';
import { ASK_QUESTIONS, askAnswer, type AskData, type AskId } from '../askVeta';
import { SAMPLE } from '../overviewStory';
import styles from './AskVeta.module.css';

/** Four preset questions answered from the data on this screen; the answer names its source. */
export function AskVeta({ data, className }: { data: AskData; className?: string }) {
  const [askId, setAskId] = useState<AskId>('needs');
  const answer = useMemo(() => askAnswer(askId, data), [askId, data]);

  return (
    <Panel title="Ask Veta" source={data.trust?.[askId] ?? SAMPLE} className={className}>
      <div className={styles.questions} role="group" aria-label="Questions">
        {ASK_QUESTIONS.map((item) => (
          <Btn
            key={item.id}
            className={styles.question}
            variant={askId === item.id ? 'chosen' : 'outline'}
            aria-pressed={askId === item.id}
            data-testid={`ask-${item.id}`}
            onClick={() => setAskId(item.id)}
          >
            {item.question}
          </Btn>
        ))}
      </div>
      <div className={styles.answer} aria-live="polite" data-testid="ask-answer">
        <p>{answer.answer}</p>
        <span data-testid="ask-source">
          <Meta>Source: {answer.source}</Meta>
        </span>
      </div>
    </Panel>
  );
}
