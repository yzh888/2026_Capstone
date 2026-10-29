import {useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent} from 'react';
import { useTranslation } from 'react-i18next';
import { locationSuggestionsApi } from '../../api/locationSuggestions';
import type { LocationSuggestion, SearchLocation } from '../../types/api';

interface LocationAutocompleteProps {
  id: string;
  ariaLabel: string;
  value: SearchLocation | null;
  onChange(
    location: SearchLocation | null,
  ): void;
  placeholder?: string;
  // Only show suggestions of these Geoapify result types (for example city or suburb).
  allowedResultTypes?: readonly string[];
  // Receives the full selected suggestion, including its selectionToken.
  onSelectSuggestion?(suggestion: LocationSuggestion): void;
  preserveInputOnInvalidate?: boolean;
}

type Status =
  | 'idle'
  | 'loading'
  | 'success'
  | 'error';

export function LocationAutocomplete({
  id,
  ariaLabel,
  value,
  onChange,
  placeholder,
  allowedResultTypes,
  onSelectSuggestion,
  preserveInputOnInvalidate = false,
}: LocationAutocompleteProps) {
  const { t } = useTranslation();
  const invalidatedByTyping = useRef(false);
  const [input, setInput] = useState(value?.label ?? '',);
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [status, setStatus] = useState<Status>('idle');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const listboxId = `${id}-listbox`;
  const hasSuggestions = suggestions.length > 0;

  useEffect(() => {
    if (invalidatedByTyping.current && value === null) { invalidatedByTyping.current = false; return; }
    setInput(value?.label ?? '');
  }, [value?.label]);

  useEffect(() => {
    const trimmedInput = input.trim();
    if (value && trimmedInput === value.label) {
      setSuggestions([]);
      setStatus('idle');
      setIsOpen(false);
      setActiveIndex(-1);
      return undefined;
    }
    if (trimmedInput.length < 3) {
      setSuggestions([]);
      setStatus('idle');
      setIsOpen(false);
      setActiveIndex(-1);
      return undefined;
    }
    const controller = new AbortController();
    const timeoutId = window.setTimeout(
      () => {
        setStatus('loading');
        // A restricted list is a service-area search, so the backend filters too.
        locationSuggestionsApi.list(trimmedInput, controller.signal, allowedResultTypes ? 'service_area' : undefined)
          .then((response) => {
            const nextSuggestions = allowedResultTypes
              ? response.suggestions.filter((suggestion) =>
                suggestion.resultType !== null
                && allowedResultTypes.includes(suggestion.resultType))
              : response.suggestions;
            setSuggestions(
              nextSuggestions,
            );
            setStatus('success');
            setIsOpen(true);
            setActiveIndex(
              nextSuggestions.length > 0
                ? 0
                : -1,
            );
          })
          .catch((error: unknown) => {
            if (
              error instanceof Error &&
              error.name === 'AbortError'
            ) {
              return;
            }
            console.error(
              'Location suggestions failed',
              error,
            );
            setSuggestions([]);
            setStatus('error');
            setIsOpen(false);
            setActiveIndex(-1);
          });
      },
      300,
    );

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [input, value?.label]);
  const updateInput = (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    setInput(event.target.value);
    setSuggestions([]);
    setStatus('idle');
    setActiveIndex(-1);
    if (value !== null) {
      invalidatedByTyping.current = preserveInputOnInvalidate;
      onChange(null);
    }
  };

  const chooseSuggestion = (suggestion: LocationSuggestion) => {
    const nextLocation: SearchLocation = {
      placeId: suggestion.placeId,
      label: suggestion.label,
      latitude: suggestion.latitude,
      longitude: suggestion.longitude,
    };
    setInput(nextLocation.label);
    setSuggestions([]);
    setStatus('idle');
    setIsOpen(false);
    setActiveIndex(-1);
    onChange(nextLocation);
    onSelectSuggestion?.(suggestion);
  };

  const clearLocation = () => {
    setInput('');
    setSuggestions([]);
    setStatus('idle');
    setIsOpen(false);
    setActiveIndex(-1);
    onChange(null);
  };

  const handleKeyDown = (
    event: KeyboardEvent<HTMLInputElement>,
  ) => {
    if (
      event.key === 'ArrowDown' &&
      hasSuggestions
    ) {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((current) =>
        current < suggestions.length - 1 ? current + 1 : 0,
      );
      return;
    }
    if (
      event.key === 'ArrowUp' &&
      hasSuggestions
    ) {
      event.preventDefault();
      setIsOpen(true);

      setActiveIndex((current) =>
        current > 0
          ? current - 1
          : suggestions.length - 1,
      );
      return;
    }
    if (event.key === 'Enter' && isOpen && activeIndex >= 0) {
      event.preventDefault();
      chooseSuggestion(suggestions[activeIndex]);
      return;
    }
    if (event.key === 'Escape') {
      setIsOpen(false);
      setActiveIndex(-1);
    }
  };

  return (
    <div className="location-autocomplete">
      <div className="location-autocomplete-input-row">
        <input
          id={id}
          type="text"
          value={input}
          placeholder={placeholder ?? t('search.locationAutocomplete.placeholder')}
          autoComplete="off"
          role="combobox"
          aria-label={ariaLabel}
          aria-autocomplete="list"
          aria-expanded={
            isOpen && hasSuggestions
          }
          aria-controls={listboxId}
          aria-activedescendant={
            isOpen && activeIndex >= 0
              ? `${id}-option-${activeIndex}`
              : undefined
          }
          aria-busy={
            status === 'loading'
          }
          onChange={updateInput}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            if (hasSuggestions) {
              setIsOpen(true);
            }
          }}
          onBlur={() => {
            setIsOpen(false);
          }}
        />

        {input ? (
          <button
            type="button"
            className="location-autocomplete-clear"
            aria-label={t('search.locationAutocomplete.clear')}
            onMouseDown={(event) =>
              event.preventDefault()
            }
            onClick={clearLocation}
          >
            ×
          </button>
        ) : null}
      </div>

      {status === 'loading' ? (
        <p className="location-autocomplete-status">
          {t('search.locationAutocomplete.searching')}
        </p>
      ) : null}

      {status === 'error' ? (
        <p
          className="location-autocomplete-status location-autocomplete-status--error"
          role="alert"
        >
          {t('search.locationAutocomplete.error')}
        </p>
      ) : null}

      {status === 'success' &&
      input.trim().length >= 3 &&
      suggestions.length === 0 ? (
        <p className="location-autocomplete-status">
          {t('search.locationAutocomplete.noMatches')}
        </p>
      ) : null}

      {isOpen && hasSuggestions ? (
        <div className="location-autocomplete-popup">
          <ul
            id={listboxId}
            className="location-autocomplete-list"
            role="listbox"
          >
            {suggestions.map(
              (suggestion, index) => (
                <li
                  id={`${id}-option-${index}`}
                  key={suggestion.placeId}
                  role="option"
                  aria-selected={
                    activeIndex === index
                  }
                  className={
                    activeIndex === index
                      ? 'location-autocomplete-option location-autocomplete-option--active'
                      : 'location-autocomplete-option'
                  }
                >
                  <button
                    type="button"
                    aria-label={`${suggestion.mainText || suggestion.label} ${suggestion.secondaryText || ''}`.trim()}
                    tabIndex={-1}
                    onMouseDown={(event) =>
                      event.preventDefault()
                    }
                    onClick={() =>
                      chooseSuggestion(
                        suggestion,
                      )
                    }
                  >
                    <strong>
                      {suggestion.mainText ||
                        suggestion.label}
                    </strong>
                    {' '}

                    {suggestion.secondaryText ? (
                      <span>
                        {
                          suggestion.secondaryText
                        }
                      </span>
                    ) : null}
                  </button>
                </li>
              ),
            )}
          </ul>

          <div className="location-autocomplete-attribution">
            <a
              href="https://www.geoapify.com/"
              target="_blank"
              rel="noreferrer"
            >
              {t('search.locationAutocomplete.poweredBy')}
            </a>

            <span aria-hidden="true">
              {' · '}
            </span>

            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noreferrer"
            >
              {t('search.locationAutocomplete.osm')}
            </a>
          </div>
        </div>
      ) : null}
    </div>
  );
}
