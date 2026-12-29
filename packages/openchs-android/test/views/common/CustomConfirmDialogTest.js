import {Alert} from "react-native";
import CustomConfirmDialog from "../../../src/views/common/CustomConfirmDialog";

const mountHost = () => {
    const host = new CustomConfirmDialog({});
    host.setState = (update) => Object.assign(host.state, update);
    CustomConfirmDialog.instance = host;
    return host;
};

describe("CustomConfirmDialog", () => {
    afterEach(() => {
        CustomConfirmDialog.instance = null;
        jest.restoreAllMocks();
    });

    it("queues a second dialog behind the open one instead of replacing it", () => {
        const host = mountHost();
        const calls = [];
        CustomConfirmDialog.show({title: "first", onYes: () => calls.push("first-yes"), onNo: () => calls.push("first-no")});
        CustomConfirmDialog.showAlert({title: "second", onOk: () => calls.push("second-ok")});

        expect(host.state.title).toBe("first");
        host.handleNo();
        expect(calls).toEqual(["first-no"]);
        expect(host.state.title).toBe("second");
        expect(host.state.visible).toBe(true);
        host.handleYes();
        expect(calls).toEqual(["first-no", "second-ok"]);
        expect(host.state.visible).toBe(false);
    });

    it("ignores back for a non-cancelable dialog", () => {
        const host = mountHost();
        const onNo = jest.fn();
        CustomConfirmDialog.show({title: "restore failed", onNo});

        host.handleCancel();

        expect(onNo).not.toHaveBeenCalled();
        expect(host.state.visible).toBe(true);
    });

    it("closes a cancelable dialog on back without running its buttons", () => {
        const host = mountHost();
        const onNo = jest.fn();
        const onCancel = jest.fn();
        CustomConfirmDialog.show({title: "switch user", onNo, onCancel, cancelable: true});

        host.handleCancel();

        expect(onNo).not.toHaveBeenCalled();
        expect(onCancel).toHaveBeenCalled();
        expect(host.state.visible).toBe(false);
    });

    it("shows a dialog opened from a button's callback right away", () => {
        const host = mountHost();
        CustomConfirmDialog.show({title: "backup", onYes: () => CustomConfirmDialog.showAlert({title: "done"})});

        host.handleYes();

        expect(host.state.title).toBe("done");
        expect(host.state.visible).toBe(true);
    });

    it("falls back to the native alert when no host is mounted", () => {
        const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
        const onYes = jest.fn();
        const onNo = jest.fn();

        CustomConfirmDialog.show({title: "t", message: "m", yesLabel: "Yes", noLabel: "No", onYes, onNo});

        expect(alert).toHaveBeenCalledWith("t", "m", [
            {text: "Yes", onPress: onYes},
            {text: "No", onPress: onNo, style: "cancel"}
        ], {cancelable: false, onDismiss: undefined});
    });
});
