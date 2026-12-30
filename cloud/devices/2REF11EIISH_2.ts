import { type ComponentInfo } from '../homeassistant'
import { allowExtendedType } from '@/util/casting'
import { Enum } from '@/util/enum'
import { type TemperatureUnit, unpackStatus } from './fridge_common'
import Dev_2REF11EII__M2, { FREEZER_F, FRIDGE_F } from './2REF11EII__M2'

// 2REF11EIISH_2 - LG French door refrigerator, sold as the GF-L570MBL (AU), RTL8711AM modem.
//
// Same 10EB/10EC/10A8 frames and status layout as 2REF11EII__M2, except:
// * the status block is 18 bytes
// * Celsius setpoints are fridge 1..7 = 7..1 C, freezer 1..9 = -15..-23 C
// * [10] displayLock: 0=unlocked 1=locked
//
// Read-only: F017 writes have not been tried on this model.

const STATUS_LEN = 18

const FRIDGE_C = new Map([1, 2, 3, 4, 5, 6, 7].map((raw) => [raw, 8 - raw]))
const FREEZER_C = new Map([1, 2, 3, 4, 5, 6, 7, 8, 9].map((raw) => [raw, -14 - raw]))

const FRESH_AIR_MODES = Enum.of({ Off: 1, Auto: 2, Power: 3 })

// Published by the parent class, but never seen to change on this model.
const UNCONFIRMED = new Set(['express_freeze', 'smart_grid'])

export default class Device extends Dev_2REF11EII__M2 {
    protected tables(unit: TemperatureUnit) {
        return unit === 'F' ? { fridge: FRIDGE_F, freezer: FREEZER_F } : { fridge: FRIDGE_C, freezer: FREEZER_C }
    }

    protected components(unit: TemperatureUnit): Record<string, ComponentInfo> {
        const base = super.components(unit)
        const temperature = (name: string, prop: string) => ({
            platform: 'sensor',
            device_class: 'temperature',
            unit_of_measurement: unit === 'F' ? '°F' : '°C',
            unique_id: `$deviceid-${prop}`,
            state_topic: `$this/${prop}`,
            name,
        })

        return allowExtendedType({
            fridge_setpoint: temperature('Fridge temperature setting', 'fridge_setpoint'),
            freezer_setpoint: temperature('Freezer temperature setting', 'freezer_setpoint'),
            fresh_air_filter: {
                platform: 'sensor',
                device_class: 'enum',
                icon: 'mdi:air-filter',
                unique_id: '$deviceid-fresh_air_filter',
                state_topic: '$this/fresh_air_filter',
                name: 'Pure N Fresh',
                options: this.freshAirModes().options,
            },
            fresh_air_filter_replace: { ...base.fresh_air_filter_replace, name: 'Pure N Fresh filter health' },
            water_filter: base.water_filter,
            water_filter_months: base.water_filter_months,
            fridge_door: base.fridge_door,
            freezer_door: base.freezer_door,
            child_lock: {
                platform: 'binary_sensor',
                icon: 'mdi:lock',
                unique_id: '$deviceid-child_lock',
                state_topic: '$this/child_lock',
                name: 'Child lock',
            },
        })
    }

    protected freshAirModes() {
        return FRESH_AIR_MODES
    }

    processAABB(buf: Buffer) {
        if (this.processCommonStatus(buf, 0x10, STATUS_LEN, this.processStatus)) return
        // the parent handles doors; its status lengths don't match this model
        if (buf[0] === 0x10 && buf[1] === 0xa8) super.processAABB(buf)
    }

    processStatus(curStatus: Buffer) {
        super.processStatus(curStatus)
        this.publishProperty('child_lock', unpackStatus(curStatus).displayLock === 1 ? 'ON' : 'OFF')
    }

    publishProperty(prop: string, value: string | number | undefined) {
        if (!UNCONFIRMED.has(prop)) super.publishProperty(prop, value)
    }

    setProperty(prop: string) {
        this.log(`${prop} is read-only on this model`)
    }
}
