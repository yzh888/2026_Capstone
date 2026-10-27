"""Public, provider-neutral errors for the NLP boundary."""


class NLPConfigurationError(RuntimeError):
    """The selected NLP backend cannot start with the current configuration."""
