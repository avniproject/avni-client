jest.mock("react-native-geolocation-service", () => ({getCurrentPosition: jest.fn()}));

import {InteractionManager} from "react-native";
import GeolocationFormElement from "../../../src/views/form/formElement/GeolocationFormElement";
import Geo from "../../../src/framework/geo";

// avni-client#2274: the location request starts after the slide and the permission check. Until it marked
// itself as running, Next on page 1 passed, and a later timeout skipped the last page's rules without a message.
describe("GeolocationFormElement on mount", () => {
    const mount = (editing, trackLocation, location = null) => {
        const element = {
            props: {editing, location, errorActionName: "SET_LOCATION_ERROR"},
            trackLocation,
            dispatchAction: jest.fn(),
            getPosition: jest.fn(),
        };
        GeolocationFormElement.prototype.componentDidMount.call(element);
        return element;
    };

    beforeEach(() => jest.spyOn(InteractionManager, "runAfterInteractions").mockImplementation(() => ({cancel: () => {}})));
    afterEach(() => jest.restoreAllMocks());

    it("marks the request as running before the deferred request starts", () => {
        const element = mount(false, true);
        expect(element.dispatchAction).toHaveBeenCalledWith("SET_LOCATION_ERROR", {value: {code: Geo.ErrorCodes.REQUEST_PENDING}});
        expect(element.getPosition).not.toHaveBeenCalled();
        expect(InteractionManager.runAfterInteractions).toHaveBeenCalledTimes(1);
    });

    it("marks nothing when editing", () => {
        const element = mount(true, true);
        expect(element.dispatchAction).not.toHaveBeenCalled();
        expect(InteractionManager.runAfterInteractions).not.toHaveBeenCalled();
    });

    it("marks nothing when Track location is off", () => {
        const element = mount(false, false);
        expect(element.dispatchAction).not.toHaveBeenCalled();
    });

    it("marks nothing when the form already has a location, but still refreshes it", () => {
        const element = mount(false, true, {x: 18.5, y: 73.8});
        expect(element.dispatchAction).not.toHaveBeenCalled();
        expect(InteractionManager.runAfterInteractions).toHaveBeenCalledTimes(1);
    });
});
