/**
 * avni-client#2278: a server reply that carries a sentence in `message` shows that sentence to the user.
 */
import ServerError, {getAvniError} from "../../src/service/ServerError";

const i18n = {t: (k) => k};
const errorFor = (status, body) => new ServerError({status, text: () => Promise.resolve(body)});

describe("getAvniError", () => {
    it("shows the sentence in a 400 body's message", async () => {
        const body = JSON.stringify({message: "Person abc is not on the server."});
        const avniError = await getAvniError(errorFor(400, body), i18n);
        expect(avniError.userMessage).toBe("Person abc is not on the server.");
        expect(avniError.showOnlyUserMessage).toBe(true);
    });

    it("keeps the error key handling for a known server error", async () => {
        const avniError = await getAvniError(errorFor(400, JSON.stringify({error: "NoCatchmentFound"})), i18n);
        expect(avniError.userMessage).toBe("NoCatchmentFoundErrorMessage");
        expect(avniError.showOnlyUserMessage).toBe(true);
    });

    it("keeps the unknown-error text when the body has no message", async () => {
        const avniError = await getAvniError(errorFor(400, "plain text"), i18n);
        expect(avniError.userMessage).toBe("unknownServerErrorReason. Http 400. plain text");
    });
});
