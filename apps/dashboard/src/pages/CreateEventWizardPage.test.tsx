// @vitest-environment happy-dom
import { DEFAULT_TYPE_COLORS, PALETTE_COLORS } from '@invite/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider.js';
import ar from '../i18n/ar.json';
import { AuthProvider } from '../lib/auth.js';
import { validateTypeDrafts } from '../lib/typeValidation.js';
import { CreateEventWizardPage } from './CreateEventWizardPage.js';

function renderWizard() {
  return render(
    <I18nProvider>
      <AuthProvider>
        <CreateEventWizardPage onNavigate={vi.fn()} />
      </AuthProvider>
    </I18nProvider>
  );
}

describe('CreateEventWizardPage & type validation', () => {
  it('validates duplicate name, duplicate/similar color, second VIP, zero types, and >8 types', () => {
    const zero = validateTypeDrafts([]);
    expect(zero.valid).toBe(false);
    expect(zero.globalIssues[0]?.key).toBe('errNoTypes');

    const dupName = validateTypeDrafts([
      {
        localId: '1',
        kind: 'regular',
        name: 'Guests',
        color: DEFAULT_TYPE_COLORS.regular,
        seatingHint: '',
        count: 5,
      },
      {
        localId: '2',
        kind: 'custom',
        name: ' guests ',
        color: PALETTE_COLORS[0]!,
        seatingHint: '',
        count: 5,
      },
    ]);
    expect(dupName.valid).toBe(false);
    expect(dupName.rowIssues['2']?.name?.key).toBe('errDuplicateName');

    const dupColor = validateTypeDrafts([
      {
        localId: '1',
        kind: 'regular',
        name: 'Regular',
        color: '#1D4ED8',
        seatingHint: '',
        count: 5,
      },
      { localId: '2', kind: 'custom', name: 'Press', color: '#1d4ed8', seatingHint: '', count: 5 },
    ]);
    expect(dupColor.valid).toBe(false);
    expect(dupColor.rowIssues['2']?.color?.key).toBe('errDuplicateColor');

    const similarColor = validateTypeDrafts([
      {
        localId: '1',
        kind: 'regular',
        name: 'Regular',
        color: '#1D4ED8',
        seatingHint: '',
        count: 5,
      },
      { localId: '2', kind: 'custom', name: 'Press', color: '#1E40AF', seatingHint: '', count: 5 },
    ]);
    expect(similarColor.valid).toBe(false);
    expect(similarColor.rowIssues['2']?.color?.key).toBe('errColorNotDistinct');

    const secondVip = validateTypeDrafts([
      {
        localId: '1',
        kind: 'vip',
        name: 'VIP 1',
        color: DEFAULT_TYPE_COLORS.vip,
        seatingHint: '',
        count: 5,
      },
      {
        localId: '2',
        kind: 'vip',
        name: 'VIP 2',
        color: PALETTE_COLORS[0]!,
        seatingHint: '',
        count: 5,
      },
    ]);
    expect(secondVip.valid).toBe(false);
    expect(secondVip.rowIssues['2']?.kind?.key).toBe('errMultipleVip');

    const nineTypes = validateTypeDrafts(
      Array.from({ length: 9 }, (_, i) => ({
        localId: String(i),
        kind: 'custom' as const,
        name: `T${i}`,
        color: PALETTE_COLORS[i] ?? '#059669',
        seatingHint: '',
        count: 1,
      }))
    );
    expect(nineTypes.valid).toBe(false);
    expect(nineTypes.globalIssues[0]?.key).toBe('errMaxTypes');
  });

  it('disables Create button in UI when validation fails (e.g. zero types)', () => {
    renderWizard();

    fireEvent.change(screen.getByLabelText(ar.eventTitleLabel), { target: { value: 'Grad 2026' } });
    fireEvent.click(screen.getByRole('button', { name: ar.wizardNext }));

    const createBtn = screen.getByRole('button', {
      name: ar.wizardCreateButton,
    }) as HTMLButtonElement;
    expect(createBtn.disabled).toBe(false);

    // Uncheck Regular -> zero types -> disabled + error shown
    fireEvent.click(screen.getByLabelText(ar.typeRegularCheckbox));
    expect(createBtn.disabled).toBe(true);
    expect(screen.getByText(ar.errNoTypes)).toBeTruthy();
  });
});
