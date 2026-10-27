from ai_review_nlp.redaction import redact_contact_details


def test_redacts_obvious_contact_details() -> None:
    result = redact_contact_details(
        "Email me@example.com, call +61 (02) 9876 5432, or see https://example.com/a."
    )
    assert result == "Email [EMAIL], call [PHONE], or see [URL]"


def test_does_not_mask_normal_rating_numbers() -> None:
    assert redact_contact_details("I rated the service 4 out of 5.") == (
        "I rated the service 4 out of 5."
    )
