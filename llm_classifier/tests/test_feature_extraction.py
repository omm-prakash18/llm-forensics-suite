from feature_extraction import extract_features, split_sentences

CLAUDE_LIKE = (
    "The concept is profoundly strange—one that challenges intuition. "
    "We find ourselves (sometimes reluctantly) in a dance of states, which is odd. "
    "It is not merely a detail; it is an invitation, although we must tread carefully."
)


def test_empty_and_symbol_only_text_returns_empty_dict():
    assert extract_features("") == {}
    assert extract_features("   \n\t ") == {}
    assert extract_features("\U0001F600\U0001F680 !!! ???") == {}


def test_basic_feature_shape_and_ranges():
    f = extract_features(CLAUDE_LIKE)
    assert set(f) >= {"em_dash_rate", "mean_sentence_length", "oxford_comma_rate", "paragraph_count"}
    assert 0 < f["type_token_ratio"] <= 1
    assert f["em_dash_rate"] > 0
    assert f["parenthetical_rate"] > 0
    assert 0 <= f["oxford_comma_rate"] <= 1
    assert f["paragraph_count"] == 1


def test_markdown_signals_detected():
    text = "# Title\n**Bold** intro.\n- one item here\n- two item here\n1. first step\n2. second step\n\nIn summary, done."
    f = extract_features(text)
    assert f["bullet_density"] > 0
    assert f["bold_header_density"] > 0
    assert f["has_numbered_steps"] == 1.0
    assert f["has_summary_ending"] == 1.0


def test_sentence_split_english_keeps_abbreviations_and_decimals():
    s = split_sentences("It costs 3.5 dollars. See e.g. the docs. Done!")
    assert s == ["It costs 3.5 dollars.", "See e.g. the docs.", "Done!"]


def test_sentence_split_non_english():
    # Regression: the old splitter required an ASCII capital after the full stop,
    # so caseless scripts were treated as one giant sentence.
    assert len(split_sentences("今天天气很好。我们去公园吧！")) == 2
    assert len(split_sentences("यह एक वाक्य है। यह दूसरा है।")) == 2
    assert len(split_sentences("Hola mundo. Éste es otro. ¿Qué tal?")) == 3


def test_emoji_and_unicode_text_does_not_crash():
    f = extract_features("Great job \U0001F389 team! Ça va très bien — vraiment. नमस्ते दुनिया।")
    assert f["mean_sentence_length"] > 0


def test_very_long_text_is_handled():
    text = ("This is a sentence that repeats, which is fine. " * 5000).strip()
    f = extract_features(text)
    assert f["mean_sentence_length"] > 5
