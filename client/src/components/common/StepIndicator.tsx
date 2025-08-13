import React from 'react';
import './StepIndicator.css';

export interface Step {
  id: string;
  title: string;
  number: number;
  status: 'pending' | 'active' | 'completed';
}

interface StepIndicatorProps {
  steps: Step[];
}

const StepIndicator: React.FC<StepIndicatorProps> = ({ steps }) => {
  return (
    <div className="step-indicator">
      {steps.map((step, index) => (
        <React.Fragment key={step.id}>
          <div className={`step step--${step.status}`}>
            <div className="step-number">{step.number}</div>
            <span className="step-title">{step.title}</span>
          </div>
          {index < steps.length - 1 && (
            <div className={`step-divider ${step.status === 'completed' ? 'step-divider--completed' : ''}`} />
          )}
        </React.Fragment>
      ))}
    </div>
  );
};

export default StepIndicator;