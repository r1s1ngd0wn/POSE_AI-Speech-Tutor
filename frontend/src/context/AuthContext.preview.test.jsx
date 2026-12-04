import React, { StrictMode } from 'react';
import { expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../lib/supabase.js', () => ({
  previewAuth: true,
  supabase: null,
  requireSupabase: () => { throw new Error('Preview does not use Supabase'); },
}));

import { AuthProvider, useAuth } from './AuthContext.jsx';

function Status() {
  const { loading, user } = useAuth();
  return <p>{loading ? 'Loading' : user ? 'Signed in' : 'Signed out'}</p>;
}

test('preview auth survives StrictMode effect cleanup without a Supabase subscription', async () => {
  localStorage.clear();
  const view = render(<StrictMode><AuthProvider><Status /></AuthProvider></StrictMode>);
  expect(await screen.findByText('Signed out')).toBeTruthy();
  expect(() => view.unmount()).not.toThrow();
});
