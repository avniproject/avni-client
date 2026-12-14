//initial code from : https://javascript.plainenglish.io/create-your-own-implementation-of-json-stringify-simiplied-version-8ab6746cdd1
import _ from 'lodash';
import {BaseEntity} from 'openchs-models';

const isArray = function (value) {
    return Array.isArray(value) && typeof value === 'object';
};

const isObject = function (value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
};

const isString = function (value) {
    return typeof value === 'string';
};

const isBoolean = function (value) {
    return typeof value === 'boolean';
};

const isNumber = function (value) {
    return typeof value === 'number';
};

// Common check for number, string and boolean value
const restOfDataTypes = function (value) {
    return isNumber(value) || isString(value) || isBoolean(value);
};

// This function will be used to remove extra comma from the arrays and object
const removeComma = function (str) {
    const tempArr = str.split('');
    tempArr.pop();
    return tempArr.join('');
};

// Redact any string value under a secret-looking key. Substring match (not exact) so it
// covers camelCase/snake_case/plural variants: accessToken, refresh_token, tokens, jwtToken, etc.
// The string-value check keeps non-secret flags like showPassword (a boolean) visible.
const sensitiveKeyPatterns = ['password', 'token'];
// A patient's ABHA number and address (abhaNumber, abhaAddress): keys that start with "abha", so gramSabha stays readable.
const sensitiveKeyPrefixes = ['abha'];
// abhaPrefill's identifier can be an Aadhaar number, so every string under it is redacted; "identifier" elsewhere is not.
const sensitiveParentKeys = ['abhaprefill'];

const isSensitiveKey = function (key, parentKey) {
    if (typeof key !== 'string') return false;
    const lower = key.toLowerCase();
    return sensitiveKeyPatterns.some((pattern) => lower.includes(pattern))
        || sensitiveKeyPrefixes.some((prefix) => lower.startsWith(prefix))
        || (typeof parentKey === 'string' && sensitiveParentKeys.includes(parentKey.toLowerCase()));
};

const shouldRedact = function (key, value, parentKey) {
    return isSensitiveKey(key, parentKey) && isString(value);
};

const duckCheckNativeRealmCollection = function (obj) {
    return (typeof obj === "object"
        && !_.isNil(_.get(obj, "removeAllListeners"))
        && !_.isNil(_.get(obj, "snapshot")));
}

const duckCheckForBaseEntity = function (obj) {
    return obj instanceof BaseEntity || (obj && obj.that && typeof obj.that === 'object');
}

function duckCheckForError(obj) {
    return obj.stack && obj.message;
}

const JSONStringifyInternal = function (obj, depth, objectMap, arrayWidth, objectKey) {
    if (depth === 0)
        return "BELOW_DEPTH";
    // Boolean and Number behave in a same way and String we need to add extra quotes
    if (restOfDataTypes(obj)) {
        const passQuotes = isString(obj) ? `"` : '';
        return `${passQuotes}${obj}${passQuotes}`;
    }

    // Recursive function call for Arrays to handle nested arrays
    if (isArray(obj)) {
        let arrStr = '';
        obj.forEach((eachValue, index) => {
            if (index === arrayWidth) arrStr += "....";
            if (index >= arrayWidth) return;
            arrStr += JSONStringifyInternal(eachValue, depth - 1, objectMap, arrayWidth);
            arrStr += ','
        });

        return `[` + removeComma(arrStr) + `]`;
    }

    if (duckCheckNativeRealmCollection(obj, objectKey)) {
        return "<realm-collection>";
    }

    // Check if it's a BaseEntity (Avni model object) and serialize only the 'that' wrapper
    if (duckCheckForBaseEntity(obj)) {
        return '{"that":{}}';
    }

    // Recursive function call for Object to handle nested Object
    if (isObject(obj) && _.isNil(objectMap.get(obj))) {
        objectMap.set(obj, true);
        let objStr = '';
        const objKeys = Object.keys(obj);
        objKeys.forEach((eachKey) => {
            const eachValue = obj[eachKey];
            const serialisedValue = shouldRedact(eachKey, eachValue, objectKey) ? '"<redacted>"' : JSONStringifyInternal(eachValue, depth - 1, objectMap, arrayWidth, eachKey);
            objStr += `"${eachKey}":${serialisedValue},`;
        });
        if (duckCheckForError(obj)) {
            objStr += `message:${obj.message},`;
            objStr += `stack:${obj.stack},`;
        }

        return `{` + removeComma(objStr) + `}`;
    } else if (!_.isNil(objectMap.get(obj))) {
        return "<object_repeated>";
    } else {
        return obj;
    }
};

// This class is not meant for production purposes, it is to be used for developer assistance like logging.
// It supports recursive object structure, native realm collection, restricting array width (number of elements that can be stringified), and object tree depth
export const JSONStringify = function (obj, objectTreeDepth = 3, arrayWidth = 4) {
    const objectMap = new Map();
    return JSONStringifyInternal(obj, objectTreeDepth, objectMap, arrayWidth);
}
