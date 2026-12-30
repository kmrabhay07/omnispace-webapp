package com.omnispace;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.omnispace.model.DesignProject;
import jakarta.validation.Validation;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;

class StudioProjectTest {
    private final ObjectMapper json = new ObjectMapper();

    @Test void precisionPreferencesAndObjectFlagsSurviveSerialization() throws Exception {
        var project = new DesignProject();
        project.setUnitSystem("m"); project.setSnapMode("objects"); project.setSnapStep(0.25);
        var item = new DesignProject.PlacedFurniture();
        item.setHidden(true); item.setLocked(true); project.getPlacedFurniture().add(item);
        var restored = json.readValue(json.writeValueAsString(project), DesignProject.class);
        assertThat(restored.getUnitSystem()).isEqualTo("m");
        assertThat(restored.getSnapMode()).isEqualTo("objects");
        assertThat(restored.getPlacedFurniture().get(0).getHidden()).isTrue();
        assertThat(restored.getPlacedFurniture().get(0).getLocked()).isTrue();
    }

    /** The shape the 2D to 3D studio sends: everything drawn must come back when the plan is reopened. */
    private static final String PLAN = """
        {"name":"House","houseTheme":"NORDIC","autoFurnish":false,"floorPlanFromPicture":true,
         "floorPlanOpenings":[{"x1":0.1,"z1":0,"x2":0.2,"z2":0,"kind":"door","thickness":0.02,"flip":3}],
         "floorPlanRooms":[{"id":1,"label":"Puja Room","x":0,"z":0,"width":0.5,"depth":1,"areaRatio":0.5,"kind":"study",
           "outline":[{"x":0,"z":0},{"x":0.5,"z":0},{"x":0.5,"z":1}],"clear":{"x":0,"z":0,"width":0.5,"depth":1}}],
         "placedFurniture":[{"instanceId":"cf-1","furnitureId":"decor-1","name":"Plant","modelKind":"plant",
           "x":50,"y":50,"width":2,"height":2,"rotation":0}]}""";

    @Test void doorsWindowsRoomsAndStyleSurviveSerialization() throws Exception {
        var sent = json.readValue(PLAN, DesignProject.class);
        var restored = json.readValue(json.writeValueAsString(sent), DesignProject.class);
        assertThat(restored).isEqualTo(sent);
        assertThat(restored.getFloorPlanOpenings().get(0).getFlip()).isEqualTo(3);
        assertThat(restored.getFloorPlanRooms().get(0).getLabel()).isEqualTo("Puja Room");
        assertThat(restored.getFloorPlanRooms().get(0).getOutline()).hasSize(3);
        assertThat(restored.getFloorPlanRooms().get(0).getClear().getWidth()).isEqualTo(0.5);
        assertThat(restored.getPlacedFurniture().get(0).getModelKind()).isEqualTo("plant");
        assertThat(restored.getHouseTheme()).isEqualTo("NORDIC");
        assertThat(restored.getAutoFurnish()).isFalse();
        assertThat(restored.getFloorPlanFromPicture()).isTrue();
    }

    @Test void impossibleDoorsAndRoomsAreRejected() throws Exception {
        try (var factory = Validation.buildDefaultValidatorFactory()) {
            var validator = factory.getValidator();
            var project = json.readValue(PLAN, DesignProject.class);
            assertThat(validator.validate(project)).isEmpty();
            project.getFloorPlanOpenings().get(0).setKind("hatch");
            project.getFloorPlanOpenings().get(0).setX1(7.0);
            project.getFloorPlanRooms().get(0).getOutline().get(0).setX(-1.0);
            project.setHouseTheme("UNKNOWN");
            assertThat(validator.validate(project)).hasSize(4);
        }
    }

    @Test void oldProjectsNeedNoNewRequiredFieldsAndInvalidPreferencesAreRejected() {
        try (var factory = Validation.buildDefaultValidatorFactory()) {
            var validator = factory.getValidator();
            var project = new DesignProject(); project.setName("Legacy room");
            assertThat(validator.validate(project)).isEmpty();
            project.setUnitSystem("invalid"); project.setSnapMode("unsupported"); project.setSnapStep(-1.0);
            assertThat(validator.validate(project)).hasSize(3);
        }
    }
}
