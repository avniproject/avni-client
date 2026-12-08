import {expect} from "chai";

const loadBugsnagModule = (start) => {
    jest.resetModules();
    jest.doMock("@bugsnag/react-native", () => ({__esModule: true, default: {start}}));
    jest.doMock("react-native", () => ({NativeModules: {}}));
    jest.doMock("../../src/framework/Config", () => ({__esModule: true, default: {ENV: "staging"}}));
    jest.doMock("../../src/utility/General", () => ({
        __esModule: true,
        default: {logDebug: jest.fn(), logError: jest.fn()}
    }));
    return require("../../src/utility/bugsnag");
};

describe("startJsClient", () => {
    const originalErrorUtils = global.ErrorUtils;
    let currentHandler;
    const appHandler = () => "app";
    const sdkHandler = () => "sdk";

    beforeEach(() => {
        currentHandler = appHandler;
        global.ErrorUtils = {
            getGlobalHandler: () => currentHandler,
            setGlobalHandler: (handler) => { currentHandler = handler; }
        };
        jest.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        global.ErrorUtils = originalErrorUtils;
        console.warn.mockRestore();
    });

    it("puts back the JS error handler that Bugsnag.start replaces", () => {
        const start = jest.fn(() => global.ErrorUtils.setGlobalHandler(sdkHandler));
        const {startJsClient} = loadBugsnagModule(start);
        currentHandler = appHandler;

        startJsClient();

        expect(start.mock.calls.length).to.equal(2);
        expect(currentHandler).to.equal(appHandler);
    });

    it("puts back the JS error handler when Bugsnag.start throws", () => {
        const start = jest.fn(() => {
            global.ErrorUtils.setGlobalHandler(sdkHandler);
            throw new Error("start failed");
        });
        const {startJsClient} = loadBugsnagModule(start);
        currentHandler = appHandler;

        expect(() => startJsClient()).to.throw("start failed");
        expect(currentHandler).to.equal(appHandler);
    });

    it("leaves the JS error handler in place when the module loads without the native initializer", () => {
        const start = jest.fn(() => global.ErrorUtils.setGlobalHandler(sdkHandler));
        loadBugsnagModule(start);

        expect(start.mock.calls.length).to.equal(1);
        expect(currentHandler).to.equal(appHandler);
    });
});
