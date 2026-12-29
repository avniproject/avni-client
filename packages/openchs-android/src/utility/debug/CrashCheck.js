import {DeviceEventEmitter} from 'react-native';
import General from "../General";

// Dev builds only: the JS cases of scripts/bugsnag_device_check.sh, sent by the debug CrashCheckReceiver.
// The message is "<case> <run id>"; the script finds this run's log line by the id.
export const installCrashCheck = () => DeviceEventEmitter.addListener('AvniCrashCheck', (message) => {
    const [checkCase, runId = ''] = message.split(' ');
    console.log(`AvniCrashCheck: running ${checkCase} ${runId}`);
    if (checkCase === 'js') {
        setTimeout(() => {
            throw new Error('AvniCrashCheck: JS crash');
        }, 0);
    } else if (checkCase === 'logged') {
        console.error('AvniCrashCheck: logged error');
        General.logError('AvniCrashCheck', 'logged error');
    } else if (checkCase === 'rejection') {
        Promise.reject(new Error('AvniCrashCheck: unhandled rejection'));
    }
});
