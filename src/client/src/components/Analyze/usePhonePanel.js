import { useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PANEL_PARAM } from './panelParams';
import { DEFAULT_PHONE_PANEL, nextPhonePanel, parsePhonePanel } from './phonePanel';

// Which panel a phone shows lives in the URL (?panel=) so Back leaves Notes for
// the passage. Off a phone it is inert: desktop history is unchanged.
const usePhonePanel = isPhone => {
    const [searchParams, setSearchParams] = useSearchParams();
    const current = parsePhonePanel(searchParams.get(PANEL_PARAM));
    const panel = isPhone ? current : DEFAULT_PHONE_PANEL;

    const write = (next, replace) => {
        setSearchParams(prev => {
            const params = new URLSearchParams(prev);
            if (next === DEFAULT_PHONE_PANEL) params.delete(PANEL_PARAM);
            else params.set(PANEL_PARAM, next);
            return params;
        }, { replace });
    };

    // Callbacks read the latest values through a ref so they stay stable:
    // Analyze's ?note= effect depends on jumpPanel and must not refire (and
    // drag the reader back to Notes) every time the URL changes.
    const latest = useRef({ isPhone, current, write });
    latest.current = { isPhone, current, write };

    const selectPanel = useCallback(next => {
        if (latest.current.isPhone) latest.current.write(next, true);
    }, []);

    const jumpPanel = useCallback((event, options = {}) => {
        const { isPhone: onPhone, current: now, write: put } = latest.current;
        if (!onPhone) return;
        const next = nextPhonePanel(now, event);
        if (next !== now) put(next, Boolean(options.replace));
    }, []);

    return { panel, selectPanel, jumpPanel };
};

export default usePhonePanel;
