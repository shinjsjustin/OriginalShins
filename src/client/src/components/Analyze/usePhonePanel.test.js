import { renderHook, act } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import usePhonePanel from './usePhonePanel';

const setup = (url, isPhone) => {
    const wrapper = ({ children }) => <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>;
    return renderHook(() => ({
        panel: usePhonePanel(isPhone),
        location: useLocation(),
        type: useNavigationType(),
        navigate: useNavigate(),
    }), { wrapper });
};

const params = result => new URLSearchParams(result.current.location.search);

describe('usePhonePanel', () => {
    test('on a phone, panel reads ?panel= and falls back to primary', () => {
        expect(setup('/analyze?panel=notes', true).result.current.panel.panel).toBe('notes');
        expect(setup('/analyze?panel=bogus', true).result.current.panel.panel).toBe('primary');
        expect(setup('/analyze', true).result.current.panel.panel).toBe('primary');
    });

    test('selectPanel replaces history and keeps the other params', () => {
        const { result } = setup('/analyze?l=40.5&r=45.5&side=scrolls', true);
        act(() => result.current.panel.selectPanel('compare'));
        expect(result.current.type).toBe('REPLACE');
        expect(params(result).get('panel')).toBe('compare');
        expect(params(result).get('l')).toBe('40.5');
        expect(params(result).get('r')).toBe('45.5');
        expect(params(result).get('side')).toBe('scrolls');
        expect(result.current.panel.panel).toBe('compare');
    });

    test('selecting the default panel drops the param', () => {
        const { result } = setup('/analyze?l=1.1&panel=notes', true);
        act(() => result.current.panel.selectPanel('primary'));
        expect(params(result).has('panel')).toBe(false);
        expect(params(result).get('l')).toBe('1.1');
    });

    test('jumpPanel pushes an entry when the panel changes, so Back returns', () => {
        const { result } = setup('/analyze?l=1.1', true);
        act(() => result.current.panel.jumpPanel('noteCreated'));
        expect(result.current.type).toBe('PUSH');
        expect(result.current.panel.panel).toBe('notes');
        act(() => result.current.navigate(-1));
        expect(result.current.panel.panel).toBe('primary');
    });

    test('jumpPanel with replace replaces instead of pushing', () => {
        const { result } = setup('/analyze?l=1.1', true);
        act(() => result.current.panel.jumpPanel('openNote', { replace: true }));
        expect(result.current.type).toBe('REPLACE');
        expect(result.current.panel.panel).toBe('notes');
    });

    test('jumpPanel writes nothing when the panel would not change', () => {
        const { result } = setup('/analyze?l=1.1&panel=notes', true);
        act(() => result.current.panel.jumpPanel('addedToNote'));
        expect(result.current.type).toBe('POP');
        expect(params(result).get('panel')).toBe('notes');
    });

    test('off a phone, panel is primary and nothing touches the URL', () => {
        const { result } = setup('/analyze?l=1.1&panel=notes', false);
        expect(result.current.panel.panel).toBe('primary');
        act(() => result.current.panel.selectPanel('compare'));
        act(() => result.current.panel.jumpPanel('noteCreated'));
        expect(result.current.location.search).toBe('?l=1.1&panel=notes');
        expect(result.current.type).toBe('POP');
    });
});
