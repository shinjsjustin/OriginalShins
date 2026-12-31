import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import Login from './Login';

const originalFetch = global.fetch;

afterEach(() => {
    global.fetch = originalFetch;
    localStorage.clear();
});

const logInAnswering = (status, body) => {
    global.fetch = jest.fn().mockResolvedValue({ status, json: async () => body });
    render(
        <MemoryRouter initialEntries={['/login']}>
            <Routes>
                <Route path="/login" element={<Login />} />
                <Route path="/analyze" element={<p>analyze page</p>} />
            </Routes>
        </MemoryRouter>
    );
    fireEvent.change(screen.getByPlaceholderText('Email'), { target: { value: 'a@b.co' } });
    fireEvent.change(screen.getByPlaceholderText('Password'), { target: { value: 'secret12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log In' }));
};

test.each([
    [400, 'Enter your email and password.'],
    [401, 'Wrong email or password.'],
    [403, 'This account does not have access.'],
    [429, 'Too many failed logins. Try again in a few minutes.'],
    [404, 'Server error — please try again.'],
    [500, 'Server error — please try again.'],
])('a %i answer shows its message and stores no token', async (status, message) => {
    logInAnswering(status, { error: 'from the server', token: 'must-not-be-kept' });

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(localStorage.getItem('token')).toBeNull();
});

test('a 200 stores the token and opens /analyze', async () => {
    logInAnswering(200, { token: 'signed-token' });

    expect(await screen.findByText('analyze page')).toBeInTheDocument();
    expect(localStorage.getItem('token')).toBe('signed-token');
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toMatch(/\/auth\/login$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ email: 'a@b.co', password: 'secret12' });
});
