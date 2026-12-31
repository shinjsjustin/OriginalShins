import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Navbar from './Navbar';

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
});

test('logout removes every note draft and leaves other stored values', () => {
    localStorage.setItem('token', 'a-token');
    localStorage.setItem('other', 'kept');
    sessionStorage.setItem('other', 'kept');
    sessionStorage.setItem('noteDraft:7:3', '{}');
    sessionStorage.setItem('noteDraft:8:4', '{}');
    render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Navbar /></MemoryRouter>);

    fireEvent.click(screen.getByTitle('Account'));
    fireEvent.click(screen.getByRole('button', { name: 'Logout' }));

    expect(sessionStorage.length).toBe(1);
    expect(sessionStorage.getItem('other')).toBe('kept');
    expect(localStorage.getItem('other')).toBe('kept');
    expect(localStorage.getItem('token')).toBeNull();
});
