import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AppRoutes } from '../App';
import { MediaAiStudioPanel } from '../components/ai/MediaAiStudioPanel';
import { ToastProvider } from '../components/ui/ToastProvider';
import { useAuthStore } from '../store/authStore';

describe('FlickFusion Web App (Phases 1–2)', () => {
  it('renders home screen shelves, sidebar, and mobile nav for guest user', () => {
    useAuthStore.setState({ user: null, isBootstrapping: false, health: null });

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/']}>
          <AppRoutes />
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(screen.getByText(/Welcome back/i)).toBeTruthy();
    expect(screen.getByText('Continue Watching')).toBeTruthy();
    expect(screen.getByText('Active Watch Parties')).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Primary sidebar navigation' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Mobile bottom navigation' })).toBeTruthy();
  });

  it('renders onboarding carousel slides and sign-in page', async () => {
    useAuthStore.setState({ user: null, isBootstrapping: false, health: null });

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/onboarding']}>
          <AppRoutes />
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(await screen.findByText('Stream Your Personal Library Anywhere')).toBeTruthy();
  });

  it('renders login form fields', async () => {
    useAuthStore.setState({ user: null, isBootstrapping: false, health: null });

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/login']}>
          <AppRoutes />
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(await screen.findByLabelText('Email or Username')).toBeTruthy();
    expect(screen.getByLabelText('Password')).toBeTruthy();
  });

  it('renders Personal Media Library guest instant player view', async () => {
    useAuthStore.setState({ user: null, isBootstrapping: false, health: null });

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/library']}>
          <AppRoutes />
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(await screen.findByText('Personal Media Library')).toBeTruthy();
    expect(screen.getByText('Play Local Video File')).toBeTruthy();
  });

  it('renders Watch Parties, Friends, and Messages pages cleanly', async () => {
    useAuthStore.setState({ user: null, isBootstrapping: false, health: null });

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/rooms']}>
          <AppRoutes />
        </MemoryRouter>
      </ToastProvider>,
    );
    expect(await screen.findByRole('heading', { name: 'Watch Parties' })).toBeTruthy();

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/friends']}>
          <AppRoutes />
        </MemoryRouter>
      </ToastProvider>,
    );
    expect(await screen.findByRole('heading', { name: 'Friends' })).toBeTruthy();

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/messages']}>
          <AppRoutes />
        </MemoryRouter>
      </ToastProvider>,
    );
    expect(await screen.findByRole('heading', { name: 'Messages' })).toBeTruthy();

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/discover']}>
          <AppRoutes />
        </MemoryRouter>
      </ToastProvider>,
    );
    expect(await screen.findByRole('heading', { name: 'Discover' })).toBeTruthy();
  });

  it('renders Phase 5 MediaAiStudioPanel with spoiler guard cutoff', () => {
    render(
      <ToastProvider>
        <MemoryRouter>
          <MediaAiStudioPanel
            mediaId="00000000-0000-4000-8000-000000000001"
            mediaTitle="Orbit Frontier"
            isOwner
            subtitles={[]}
            currentPositionSec={65}
            onSeekToSec={() => undefined}
            onSubtitlesUpdated={() => undefined}
          />
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(screen.getByText(/FlickFusion AI Studio/i)).toBeTruthy();
    expect(screen.getByText(/Spoiler Guard Active/i)).toBeTruthy();
    expect(screen.getByText(/1:05/)).toBeTruthy();
  });
});
