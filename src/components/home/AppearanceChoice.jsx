export default function AppearanceChoice({ label, value, onChange, options }) {
  return (
    <div className="appearance-choice">
      <span className="appearance-choice-label">{label}</span>
      <div className="theme-options appearance-choice-options" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`theme-option${value === option.value ? ' active' : ''}`}
            onClick={() => onChange(option.value)}
            aria-pressed={value === option.value}
          >
            {option.icon}
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}