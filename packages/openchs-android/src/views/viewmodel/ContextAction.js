class ContextAction {
    constructor(labelKey, onPressFunc, color, disabled = false) {
        this.labelKey = labelKey;
        this.onPressFunc = onPressFunc;
        this.color = color;
        this.disabled = disabled;
    }
}

export default ContextAction;
