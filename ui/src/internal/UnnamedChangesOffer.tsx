// Offers to put a name to the changes a noggin saved as `user`, before noggin
// could tell people apart.

import { useEffect, useState } from 'react';
import { LEGACY_PERSON_ID, countChangesBy, type Noggin } from '@noggin/engine';
import { Icon } from '../Icon';
import { useFindPeople, usePersonChoice } from '../NogginIdentityProvider';
import { useSavedSetting } from '../settings';
import { WorkButton } from '../WorkIndicator';
import { nogginSpot, startWork } from '../work.js';
import { PersonMenu, accountLabel } from './PersonMenu';

/** Put off until the noggin is next opened. */
const putOff = new WeakSet<Noggin>();

export function UnnamedChangesOffer({ noggin }: { noggin: Noggin }) {
  const { location } = noggin;
  const canFind = useFindPeople() !== null;
  const { current } = usePersonChoice(location);
  const [isOther, saveIsOther] = useSavedSetting('identity.unnamedIsOther', location);
  const [, setRev] = useState(0);

  useEffect(() => {
    const sub = noggin.onDidChange(() => setRev((rev) => rev + 1));
    return () => sub.dispose();
  }, [noggin]);

  if (!canFind || !current || isOther || putOff.has(noggin)) return null;
  const count = countChangesBy(noggin, LEGACY_PERSON_ID);
  if (count === 0) return null;
  const one = count === 1;
  const spot = nogginSpot(location, 'unnamed');

  return (
    <div className="noggin-stack-pane-banner">
      <div className="noggin-unnamed-offer" role="group" aria-label="Changes with no name">
        <div className="noggin-unnamed-offer-text">
          <strong>{one ? 'Is this change yours?' : `Are these ${count} changes yours?`}</strong>
          <span>{one ? 'It was' : 'They were'}{' saved as "user", before noggin could tell people apart.'}</span>
        </div>
        <div className="noggin-unnamed-offer-actions">
          <WorkButton
            spot={spot}
            name="mine"
            className="noggin-stack-inline-btn primary"
            onClick={() => {
              void startWork({ spot, name: 'mine', doing: 'Adding your name' }, (signal) => (
                noggin.replaceCollaborator({ from: LEGACY_PERSON_ID, to: current.id, name: current.name }, { signal })
              ));
            }}
          >
            {one ? "Yes, it's mine" : "Yes, they're mine"}
          </WorkButton>
          <PersonMenu location={location}>
            <button type="button" className="noggin-unnamed-offer-person">
              as {accountLabel(current)} <Icon name="chevron-down" />
            </button>
          </PersonMenu>
          <WorkButton
            spot={spot}
            name="other"
            className="noggin-stack-inline-btn"
            onClick={() => {
              void startWork({ spot, name: 'other', doing: 'Saving your answer' }, (signal) => saveIsOther(true, { signal }));
            }}
          >
            {"No, someone else's"}
          </WorkButton>
          <button
            type="button"
            className="noggin-stack-inline-btn"
            onClick={() => { putOff.add(noggin); setRev((rev) => rev + 1); }}
          >
            Not now
          </button>
        </div>
      </div>
    </div>
  );
}
