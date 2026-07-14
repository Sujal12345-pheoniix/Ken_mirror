// ============================================================================
// DUPLI DOMAIN MODELS (DDD / TypeScript)
// Implements Domain Entities, Value Objects, Aggregates, and Domain Events.
// ============================================================================

/**
 * Value Object representing a URL, ensuring formatting and protocols are valid.
 */
export class WebUrl {
  private readonly value: string;

  constructor(url: string) {
    if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) {
      throw new Error(`Invalid web URL format: ${url}`);
    }
    this.value = url;
  }

  toString(): string {
    return this.value;
  }
}

/**
 * Value Object representing a CSS Selector.
 */
export class CssSelector {
  private readonly value: string;

  constructor(selector: string) {
    if (!selector || selector.trim().length === 0) {
      throw new Error('CSS Selector cannot be empty');
    }
    this.value = selector.trim();
  }

  toString(): string {
    return this.value;
  }
}

/**
 * Value Object representing bounding box coordinates of an element.
 */
export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Base Domain Event definition
 */
export interface DomainEvent {
  occurredAt: Date;
  eventName: string;
}

// ----------------------------------------------------------------------------
// AGGREGATE ROOT: Tenant
// ----------------------------------------------------------------------------
export class Tenant {
  constructor(
    public readonly id: string,
    public name: string,
    public domain: string,
    public readonly createdAt: Date
  ) {}

  updateName(newName: string): void {
    if (!newName || newName.trim().length === 0) {
      throw new Error('Tenant name cannot be empty');
    }
    this.name = newName;
  }
}

// ----------------------------------------------------------------------------
// ENTITY: UIComponent
// Represents an interactive element captured inside a page
// ----------------------------------------------------------------------------
export class UIComponent {
  constructor(
    public readonly id: string,
    public readonly selector: CssSelector,
    public semanticRole: string,
    public label: string,
    public placeholder: string,
    public isInteractive: boolean,
    public boundingBox: BoundingBox,
    public validationRules: Record<string, any> = {},
    public aiAnnotations: Record<string, any> = {}
  ) {}

  updateSemanticRole(role: string, confidence: number): void {
    this.semanticRole = role;
    this.aiAnnotations.confidence = confidence;
  }
}

// ----------------------------------------------------------------------------
// AGGREGATE ROOT: CapturedPage
// Represents a single captured route/state from the original application
// ----------------------------------------------------------------------------
export class CapturedPage {
  private _components: UIComponent[] = [];

  constructor(
    public readonly id: string,
    public readonly appId: string,
    public readonly route: string,
    public pageTitle: string,
    public domSnapshotUrl: string,
    public screenshotUrl: string | null,
    public accessibilityTree: Record<string, any>,
    public readonly createdAt: Date
  ) {}

  get components(): readonly UIComponent[] {
    return this._components;
  }

  addComponent(component: UIComponent): void {
    if (this._components.some(c => c.selector.toString() === component.selector.toString())) {
      throw new Error(`Component with selector ${component.selector} already exists on this page`);
    }
    this._components.push(component);
  }

  removeComponent(componentId: string): void {
    this._components = this._components.filter(c => c.id !== componentId);
  }
}

// ----------------------------------------------------------------------------
// AGGREGATE ROOT: SimulationEnvironment
// Houses mock states and interceptor logic for mocking backend APIs locally
// ----------------------------------------------------------------------------
export class SimulationEnvironment {
  constructor(
    public readonly id: string,
    public readonly appId: string,
    public name: string,
    public description: string,
    public initialState: Record<string, any>,
    public apiInterceptRules: Array<{ urlPattern: string; method: string; statePath: string }>
  ) {}

  updateState(path: string, val: any): void {
    // Basic dynamic setter using state paths (e.g., 'users.0.name')
    const keys = path.split('.');
    let current = this.initialState;
    for (let i = 0; i < keys.length - 1; i++) {
      const key = keys[i];
      if (!(key in current)) {
        current[key] = {};
      }
      current = current[key];
    }
    current[keys[keys.length - 1]] = val;
  }
}

// ----------------------------------------------------------------------------
// AGGREGATE ROOT: Workflow
// Defines training steps and validations for the simulation guided mode
// ----------------------------------------------------------------------------
export interface WorkflowStep {
  id: string;
  stepNumber: number;
  pageId: string;
  targetSelector: CssSelector | null;
  actionType: 'click' | 'fill' | 'select' | 'verify';
  expectedValue?: string;
  instructions: string;
  tooltipPosition: 'top' | 'bottom' | 'left' | 'right';
  isOptional: boolean;
}

export class Workflow {
  private _steps: WorkflowStep[] = [];

  constructor(
    public readonly id: string,
    public readonly simEnvId: string,
    public name: string,
    public description: string,
    public role: string,
    public isPublished: boolean
  ) {}

  get steps(): readonly WorkflowStep[] {
    return this._steps.sort((a, b) => a.stepNumber - b.stepNumber);
  }

  addStep(step: WorkflowStep): void {
    if (this._steps.some(s => s.stepNumber === step.stepNumber)) {
      throw new Error(`Step number ${step.stepNumber} already exists in this workflow`);
    }
    this._steps.push(step);
  }

  reorderSteps(orderedIds: string[]): void {
    const updatedSteps: WorkflowStep[] = [];
    orderedIds.forEach((id, index) => {
      const step = this._steps.find(s => s.id === id);
      if (!step) throw new Error(`Step with ID ${id} not found in workflow`);
      updatedSteps.push({ ...step, stepNumber: index + 1 });
    });
    this._steps = updatedSteps;
  }
}

// ----------------------------------------------------------------------------
// AGGREGATE ROOT: LearnerSession
// Tracks user attempts, scores, and execution events
// ----------------------------------------------------------------------------
export class LearnerSession {
  public endedAt: Date | null = null;
  public score: number = 0;
  public status: 'active' | 'completed' | 'failed' | 'abandoned' = 'active';

  constructor(
    public readonly id: string,
    public readonly workflowId: string,
    public readonly simEnvId: string,
    public readonly userId: string,
    public currentStepNumber: number,
    public currentDynamicState: Record<string, any>,
    public readonly startedAt: Date
  ) {}

  processEvent(
    event: { type: string; selector?: string; value?: string },
    expectedStep: WorkflowStep | null
  ): { isCorrect: boolean; nextStepNumber: number } {
    if (this.status !== 'active') {
      throw new Error('Cannot process events on an inactive session');
    }

    if (!expectedStep) {
      // Free play exploration mode
      return { isCorrect: true, nextStepNumber: this.currentStepNumber };
    }

    let isCorrect = false;

    // Validate if the event action matches the expected step configuration
    if (event.type === expectedStep.actionType) {
      if (expectedStep.targetSelector) {
        isCorrect = event.selector === expectedStep.targetSelector.toString();
      } else {
        isCorrect = true;
      }

      if (isCorrect && expectedStep.expectedValue !== undefined) {
        isCorrect = event.value === expectedStep.expectedValue;
      }
    }

    if (isCorrect) {
      this.currentStepNumber++;
    } else if (!expectedStep.isOptional) {
      // Step failed validation - record score impact or trigger helper flags
    }

    return { isCorrect, nextStepNumber: this.currentStepNumber };
  }

  complete(finalScore: number): void {
    this.status = 'completed';
    this.score = finalScore;
    this.endedAt = new Date();
  }
}
