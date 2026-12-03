import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ClassifierDashboard from '../ClassifierDashboard';
import { api } from '../lib/api';
import { readJsonArray, HISTORY_KEY } from '../lib/storage';

const RESULT = {
  winner: 'Claude', confidence: 0.72, is_fallback: true,
  scores: { 'GPT-4': 0.1, Claude: 0.72, Gemini: 0.08, LLaMA: 0.05, Mistral: 0.05 },
  top_signals: ['Em dashes'], reasoning: 'Looks discursive.',
  sentences: ['It is profound—truly.', 'Plain sentence here.'],
};

describe('ClassifierDashboard', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('disables analysis until the minimum word count and shows counts', () => {
    render(<ClassifierDashboard />);
    const button = screen.getByRole('button', { name: /analyse signature/i });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/text to analyse/i), { target: { value: 'only a few words' } });
    expect(screen.getByText(/4 words/)).toBeInTheDocument();
    expect(screen.getByText(/26 more words needed/)).toBeInTheDocument();
    expect(button).toBeDisabled();
  });

  it('classifies a sample, renders gauge, highlights and stores history', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ data: RESULT });
    render(<ClassifierDashboard />);
    fireEvent.click(screen.getByRole('button', { name: /claude style/i }));
    fireEvent.click(screen.getByRole('button', { name: /analyse signature/i }));
    expect(await screen.findByRole('img', { name: /confidence 72 percent/i })).toBeInTheDocument();
    expect(screen.getByText(/1 of 2 sentences/)).toBeInTheDocument();
    expect(screen.getByText(/rule-based estimate/i)).toBeInTheDocument();
    expect(readJsonArray(HISTORY_KEY)[0].winner).toBe('Claude');
  });

  it('supports Ctrl+Enter and shows server errors with retry', async () => {
    vi.spyOn(api, 'post').mockRejectedValue({ response: { status: 400, data: { detail: 'Text contains no words to analyse.' } } });
    render(<ClassifierDashboard />);
    const input = screen.getByLabelText(/text to analyse/i);
    fireEvent.change(input, { target: { value: 'word '.repeat(40) } });
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    expect(await screen.findByRole('alert')).toHaveTextContent('Text contains no words to analyse.');
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
  });

  it('copes with a result missing optional fields', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ data: { winner: 'GPT-5', confidence: 0.3, scores: { 'GPT-5': 1 } } });
    render(<ClassifierDashboard />);
    fireEvent.change(screen.getByLabelText(/text to analyse/i), { target: { value: 'Sentence one is here. '.repeat(10) } });
    fireEvent.click(screen.getByRole('button', { name: /analyse signature/i }));
    await waitFor(() => expect(screen.getByText(/low confidence/i)).toBeInTheDocument());
  });
});
