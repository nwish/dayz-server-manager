class CfgPatches
{
    class DZMBridge
    {
        requiredVersion = 0.1;
        requiredAddons[] = {"DZ_Data", "DZ_Scripts"};
        units[] = {};
        weapons[] = {};
    };
};

class CfgMods
{
    class DZMBridge
    {
        dir = "DZMBridge";
        name = "DZMBridge";
        type = "mod";
        dependencies[] = {"Mission"};

        class defs
        {
            class missionScriptModule
            {
                value = "";
                files[] = {"DZMBridge/scripts/5_Mission"};
            };
        };
    };
};
